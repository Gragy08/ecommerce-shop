import { Request, Response } from 'express';
import { generateRandomNumber, generateRandomString } from '../../helpers/generate.helper';
import Order from '../../models/order.model';
import Product from '../../models/product.model';
import ProductVariant from '../../models/product-variant.model';
import AttributeProduct from '../../models/attribute-product.model';
import Coupon from '../../models/coupon.model';
import { getInfoAddress } from '../../helpers/location.helper';
import axios from 'axios';
import moment from 'moment';
import hmacSHA256 from 'crypto-js/hmac-sha256';
import { renderFile } from 'pug';
import fs from "fs";
import { addPointAfterPayment, addPointByAmount } from '../../helpers/point.helper';
import { validateDealerDebtCheckout } from '../../helpers/credit.helper';
import { pointConfig } from '../../configs/variable.config';
import AccountUser from '../../models/account-user.model';
import { getApiPayment, getApiShipping, getGeneral, getWholesalePolicy } from '../../configs/setting.config';
import { upsertCustomerFromOrder } from '../admin/customer.controller';


export const createPost = async (req: Request, res: Response) => {
  const isWholesale = Boolean(res.locals.isWholesale);
  const dataFinal: any = {};

  // Thêm userId
  dataFinal.userId = res.locals.accountUser?.id || "";

  // Thêm code
  let code = "";
  let existCode = true;
  while (existCode) {
    code = generateRandomString(2).toUpperCase() + generateRandomNumber(6);
    const existOrderCode = await Order.findOne({
      code: code
    });
    if (!existOrderCode) {
      existCode = false;
    };
  }
  dataFinal.code = code;

  // Thêm các trường có sẵn
  dataFinal.fullName = req.body.fullName;
  dataFinal.phone = req.body.phone;
  dataFinal.address = req.body.address;
  dataFinal.longitude = req.body.longitude;
  dataFinal.latitude = req.body.latitude;
  dataFinal.note = req.body.note;
  dataFinal.coupon = req.body.coupon;
  dataFinal.paymentMethod = req.body.paymentMethod;
  dataFinal.paymentStatus = "unpaid";
  dataFinal.orderStatus = "pending";
  dataFinal.channel = "online";

  // Mảng items
  dataFinal.items = [];
  for (const item of req.body.items) {
    const productDetail: any = await Product.findOne({
      _id: item.productId,
      deleted: false,
      status: "active"
    });

    if(productDetail) {
      let price = 0;
      let variantId: any = undefined;
      let variantSku = productDetail.sku || "";
      let purchasePrice = productDetail.purchasePrice || 0;
      const variant = [];

      if(item.variant) {
        // Tìm đúng biến thể khớp trong danh sách
        const variantMatched: any = productDetail.variants.find((variantItem: any) => {
          return (
            variantItem.attributeValue.every((attr: any) => {
              const selected = item.variant.find((v: any) => v.attrId === attr.attrId);
              return selected && selected.value === attr.value;
            })
          );
        });
        if (variantMatched) {
          price = (isWholesale && variantMatched.priceWholeSale && variantMatched.priceWholeSale > 0)
            ? variantMatched.priceWholeSale
            : (variantMatched.priceNew || 0);
          variantId = variantMatched.variantId || undefined;
          variantSku = variantMatched.sku || variantSku;
          purchasePrice = variantMatched.purchasePrice || purchasePrice;
          if (!variantId && variantSku) {
            const pv = await ProductVariant.findOne({
              productId: productDetail._id,
              sku: variantSku
            }).select("_id").lean();
            if (pv) variantId = pv._id;
          }
        }
        for (const v of item.variant) {
          const attribute: any = await AttributeProduct
            .findOne({
              _id: v.attrId
            })
            .select("name")
            .lean();
          variant.push(`${attribute ? attribute.name : ''}: ${v.label}`);
        };
      } else {
        price = (isWholesale && productDetail.priceWholeSale && productDetail.priceWholeSale > 0)
          ? productDetail.priceWholeSale
          : (productDetail.priceNew || 0);
      }

      const itemFinal = {
        productId: item.productId,
        variantId: variantId,
        variantSku: variantSku,
        inventoryType: productDetail.inventoryType || "quantity",
        purchasePrice: purchasePrice,
        quantity: item.quantity,
        price: price,
        variant: variant.length > 0 ? variant : undefined,
        identifiers: [],
        image: productDetail.images[0],
        name: productDetail.name
      };
      dataFinal.items.push(itemFinal);
    }
  }

  // Kiểm tra ràng buộc điều kiện đơn hàng đại lý
  if (isWholesale) {
    const policy = await getWholesalePolicy();
    if (policy.enabled) {
      const totalQuantity = dataFinal.items.reduce((sum: number, it: any) => {
        if (policy.countOnlyImei && it.inventoryType !== "imei") return sum;
        return sum + (Number(it.quantity) || 1);
      }, 0);
      const totalItemsAmount = dataFinal.items.reduce((sum: number, it: any) => sum + (it.price * (Number(it.quantity) || 1)), 0);
      const minQty = policy.minQuantity || 3;
      const minTotal = policy.minOrderTotal || 20000000;
      const meetsQty = totalQuantity >= minQty;
      const meetsTotal = totalItemsAmount >= minTotal;
      const isPolicyValid = policy.conditionMode === "and" ? (meetsQty && meetsTotal) : (meetsQty || meetsTotal);

      if (!isPolicyValid) {
        res.json({
          code: "error",
          message: `Đơn hàng đại lý chưa đạt điều kiện tối thiểu (${policy.conditionMode === "and" ? `tối thiểu ${minQty} máy VÀ tổng đơn từ` : `tối thiểu ${minQty} máy HOẶC tổng đơn từ`} ${minTotal.toLocaleString("vi-VN")} đ)!`
        });
        return;
      }
    }

    dataFinal.orderType = "wholesale";
    dataFinal.priceTypeApplied = "wholesale";
  } else {
    if (dataFinal.paymentMethod === "debt") {
      res.json({
        code: "error",
        message: "Phương thức thanh toán Công nợ chỉ áp dụng cho tài khoản Đại lý đã được duyệt!"
      });
      return;
    }
    dataFinal.orderType = "retail";
    dataFinal.priceTypeApplied = "retail";
  }

  // Trường subTotal
  dataFinal.subTotal = dataFinal.items.reduce((total: number, item: any) => total + (item.price * item.quantity), 0);

  // Trường discount
  dataFinal.discount = 0;
  if(req.body.coupon) {
    const couponDetail: any = await Coupon.findOne({
      code: req.body.coupon.trim(),
      deleted: false,
      status: "active"
    });
    if (!couponDetail) {
      res.json({
        code: "error",
        message: "Mã giảm giá không tồn tại!",
      });
      return;
    }

    // Kiểm tra ngày hiệu lực
    const now = new Date();
    if (couponDetail.startDate && now < couponDetail.startDate) {
      res.json({
        code: "error",
        message: "Mã giảm giá chưa bắt đầu!",
      });
      return;
    }

    if (couponDetail.endDate && now > couponDetail.endDate) {
      res.json({
        code: "error",
        message: "Mã giảm giá đã hết hạn!",
      });
      return;
    }

    // Kiểm tra giới hạn sử dụng
    if (
      couponDetail.usageLimit &&
      couponDetail.usedCount >= couponDetail.usageLimit
    ) {
      res.json({
        code: "error",
        message: "Mã giảm giá đã hết!",
      });
      return;
    }

    // Kiểm tra giá trị đơn hàng tối thiểu
    if (dataFinal.subTotal >= couponDetail.minOrderValue) {
      if (couponDetail.typeDiscount === "percentage") {
        dataFinal.discount = (dataFinal.subTotal * couponDetail.value) / 100;

        // Giới hạn mức giảm tối đa (nếu có)
        if (couponDetail.maxDiscountValue > 0 && dataFinal.discount > couponDetail.maxDiscountValue) {
          dataFinal.discount = couponDetail.maxDiscountValue;
        }

      } else if (couponDetail.typeDiscount === "fixed") {
        dataFinal.discount = couponDetail.value;
      }

      // Cập nhật lại số lượng đã dùng
      await Coupon.updateOne({
        _id: couponDetail.id,
        deleted: false,
        status: "active"
      }, {
        usedCount: couponDetail.usedCount + 1
      })
    } else {
      // Nếu chưa đủ điều kiện áp dụng mã
      res.json({
        code: "error",
        message: `Đơn hàng chưa đạt giá trị tối thiểu: ${couponDetail.minOrderValue}đ để áp dụng mã giảm giá.`,
      });
      return;
    }
  }
  // Hết trường discount

  // Trường shippingMethod
  // Tọa độ của người gửi
  const shopLocation = {
    lat: 10.8037448,
    lng: 106.6617749
  };

  const shopInfoAddress = await getInfoAddress(shopLocation.lat, shopLocation.lng);
  
  const userInfoAddress = await getInfoAddress(dataFinal.latitude, dataFinal.longitude);

  // Tính trọng lượng đơn hàng
  const totalWeight = dataFinal.items.reduce((total: number, item: any) => total + item.quantity * 500, 0); // mỗi 1 sản phẩm nặng 500gram

  const dataGoShip = {
    shipment: {
      rate: req.body.shippingMethod,
      payer: 0, // Người trả phí, 1: Người gửi, 0: Người nhận
      address_from: {
        name: "TyPhuQuyShop",
        phone: "0982887761",
        street: "509 Nguyen Trung Truc, Phuong Rach Gia, Tinh An Giang",
        city: shopInfoAddress.city,
        district: shopInfoAddress.district,
        ward: shopInfoAddress.ward
      },
      address_to: {
        name: dataFinal.fullName,
        phone: dataFinal.phone,
        street: dataFinal.address,
        city: userInfoAddress.city,
        district: userInfoAddress.district,
        ward: userInfoAddress.ward
      },
      parcel: {
        cod: `${dataFinal.subTotal - dataFinal.discount}`,
        amount: `${dataFinal.subTotal - dataFinal.discount}`,
        weight: `${totalWeight}`,
        width: "10",
        height: "10",
        length: "10",
        metadata: "Hàng dễ vỡ, vui lòng nhẹ tay."
      }
    }
  };

  const apiShipping = await getApiShipping();

  const goshipRes = await axios.post("https://sandbox.goship.io/api/v2/shipments", dataGoShip, {
    headers: {
      Authorization: `Bearer ${apiShipping.tokenGoShip}`,
      "Content-Type": "application/json"
    }
  });

  dataFinal.shipping = {
    goshipOrderId: goshipRes.data.id,
    carrierName: goshipRes.data.carrier,
    carrierCode: goshipRes.data.carrier_short_name,
    fee: goshipRes.data.fee,
    cod: goshipRes.data.cod,
  };

  // Trường usedPoint và pointDiscount
  dataFinal.usedPoint = 0;
  dataFinal.pointDiscount = 0;
  if(res.locals.accountUser) {
    dataFinal.usedPoint = res.locals.accountUser.totalPoint - res.locals.accountUser.usedPoint;
    dataFinal.pointDiscount = dataFinal.usedPoint * pointConfig.POINT_TO_MONEY;
  } 

  // Trường total
  dataFinal.total = dataFinal.subTotal + dataFinal.shipping.fee - dataFinal.discount - dataFinal.pointDiscount;
  if (dataFinal.total < 0) dataFinal.total = 0;

  // BR-11: Kiểm soát hạn mức công nợ & tự động tính kỳ hạn thanh toán cho đơn ghi nợ B2B trên Web
  if (dataFinal.paymentMethod === "debt") {
    const creditCheck = await validateDealerDebtCheckout(String(dataFinal.userId || ""), dataFinal.total);
    if (!creditCheck.ok) {
      // Hoàn lại lượt mã giảm giá nếu đã tăng trước đó
      if (req.body.coupon && dataFinal.discount > 0) {
        await Coupon.updateOne(
          { code: req.body.coupon.trim(), deleted: false },
          { $inc: { usedCount: -1 } }
        );
      }
      res.json({
        code: "error",
        message: creditCheck.message || "Không đủ hạn mức công nợ để đặt đơn!"
      });
      return;
    }
    dataFinal.paidAmount = 0;
    dataFinal.paymentStatus = "unpaid";
    dataFinal.dueDate = creditCheck.dueDate;
  }

  // Lưu dữ liệu vào CSDL
  const newRecord = new Order(dataFinal);
  await newRecord.save();

  // Tự động đồng bộ hồ sơ khách hàng CRM
  await upsertCustomerFromOrder({
    fullName: dataFinal.fullName,
    phone: dataFinal.phone,
    address: dataFinal.address,
    userId: dataFinal.userId,
    source: "web"
  });

  // Cập nhật lại số điểm của người dùng
  if(res.locals.accountUser) {
    await AccountUser.updateOne({
      _id: res.locals.accountUser.id
    }, {
      usedPoint: res.locals.accountUser.totalPoint
    });
  }
  // Hết Cập nhật lại số điểm của người dùng

  res.json({
    code: "success",
    message: "Đặt hàng thành công!",
    orderCode: dataFinal.code,
    phone: dataFinal.phone
  })
}

export const success = async (req: Request, res: Response) => {
    const { orderCode, phone } = req.query;

  if(!orderCode || !phone) {
    res.redirect("/");
    return;
  }

  const orderDetail: any = Order.findOne({
    code: orderCode,
    phone: phone,
    deleted: false
  });

  if(!orderDetail) {
    res.redirect("/");
    return;
  }
  
  res.render("client/pages/order-success", {
    pageTitle: "Đặt hàng thành công!",
    orderCode: orderCode,
    phone: phone
  });
}

export const paymentZaloPay = async (req: Request, res: Response) => {
  const { orderCode, phone } = req.query;

  const orderDetail = await Order.findOne({
    code: orderCode,
    phone: phone,
    deleted: false
  })

  if(!orderDetail) {
    res.redirect("/");
    return;
  }

  const apiPayment = await getApiPayment();

  // APP INFO
  const config = {
    app_id: `${apiPayment.zaloPayAppId}`,
    key1: `${apiPayment.zaloPayKey1}`,
    key2: `${apiPayment.zaloPayKey2}`,
    endpoint: `${apiPayment.zaloPayDomain}/v2/create`
  };

  const settingGeneral = await getGeneral();

  const embed_data = {
    redirecturl: `${settingGeneral.domainWebsite}/order/success?orderCode=${orderCode}&phone=${phone}`
  };

  const items = [{}];
  const transID = Math.floor(Math.random() * 1000000);
  const order = {
    app_id: config.app_id,
    app_trans_id: `${moment().format('YYMMDD')}_${transID}`, // translation missing: vi.docs.shared.sample_code.comments.app_trans_id
    app_user: `${phone}-${orderCode}`,
    app_time: Date.now(), // miliseconds
    item: JSON.stringify(items),
    embed_data: JSON.stringify(embed_data),
    amount: orderDetail.total,
    description: `Thanh toán đơn hàng ${orderCode}`,
    bank_code: "",
    mac: "",
    callback_url: `${settingGeneral.domainWebsite}/order/payment-zalopay-result`
  };

  // appid|app_trans_id|appuser|amount|apptime|embeddata|item
  const data = config.app_id + "|" + order.app_trans_id + "|" + order.app_user + "|" + order.amount + "|" + order.app_time + "|" + order.embed_data + "|" + order.item;
  // cryptojs
  order.mac = hmacSHA256(data, config.key1).toString();

  const response = await axios.post(config.endpoint, null, { params: order });
  res.redirect(response.data.order_url);
}

export const paymentZalopayResult = async (req: Request, res: Response) => {
  const apiPayment = await getApiPayment();

  const config = {
    key2: `${apiPayment.zaloPayKey2}`
  };
  
  let result: any = {};

  try {
    let dataStr = req.body.data;
    let reqMac = req.body.mac;

    let mac = hmacSHA256(dataStr, config.key2).toString();

    // kiểm tra callback hợp lệ (đến từ ZaloPay server)
    if (reqMac !== mac) {
      // callback không hợp lệ
      result.return_code = -1;
      result.return_message = "mac not equal";
    }
    else {
      // thanh toán thành công
      // merchant cập nhật trạng thái cho đơn hàng
      let dataJson = JSON.parse(dataStr);

      // Cập nhật trạng thái đơn hàng & đồng bộ paidAmount + paymentLogs
      const [phone, orderCode] = dataJson.app_user.split("-");
      const paidOrder: any = await Order.findOne({
        phone: phone,
        code: orderCode,
        deleted: false
      });

      if (paidOrder && paidOrder.paymentStatus !== "paid") {
        const orderTotal = Number(paidOrder.total || 0);
        paidOrder.paymentStatus = "paid";
        paidOrder.paidAmount = orderTotal;
        if (!Array.isArray(paidOrder.paymentLogs)) {
          paidOrder.paymentLogs = [];
        }
        paidOrder.paymentLogs.push({
          amount: orderTotal,
          paymentMethod: "zalopay",
          note: "Thanh toán trực tuyến thành công qua ZaloPay",
          receivedAt: new Date(),
          receivedByName: "ZaloPay Gateway"
        });
        await paidOrder.save();

        // Tích điểm
        await addPointAfterPayment(orderCode);
        // Hết Tích điểm
      }

      result.return_code = 1;
      result.return_message = "success";
    }
  } catch (ex: any) {
    result.return_code = 0; // ZaloPay server sẽ callback lại (tối đa 3 lần)
    result.return_message = ex.message;
  }

  // thông báo kết quả cho ZaloPay server
  res.json(result);
}

export const paymentVNPay = async (req: Request, res: Response) => {
  const { orderCode, phone } = req.query;

  const orderDetail = await Order.findOne({
    code: orderCode,
    phone: phone,
    deleted: false
  })

  if(!orderDetail) {
    res.redirect("/");
    return;
  }

  let date = new Date();
  let createDate = moment(date).format('YYYYMMDDHHmmss');
  
  let ipAddr = req.headers['x-forwarded-for'] ||
      req.connection.remoteAddress ||
      req.socket.remoteAddress;
  
  const apiPayment = await getApiPayment();
  const settingGeneral = await getGeneral();
  
  let tmnCode = `${apiPayment.vnPayTmnCode}`;
  let secretKey = `${apiPayment.vnPayHashSecret}`;
  let vnpUrl = `${apiPayment.vnPayURL}`;
  let returnUrl = `${settingGeneral.domainWebsite}/order/payment-vnpay-result`;
  let orderId = `${phone}-${orderCode}-${Date.now()}`;
  const remainingToPay = Math.max(0, Number(orderDetail.total || 0) - Number(orderDetail.paidAmount || 0));
  let amount = remainingToPay > 0 ? remainingToPay : (orderDetail.total || 0);
  let bankCode = "";
  
  let locale = 'vn';
  let currCode = 'VND';
  let vnp_Params: any = {};
  vnp_Params['vnp_Version'] = '2.1.0';
  vnp_Params['vnp_Command'] = 'pay';
  vnp_Params['vnp_TmnCode'] = tmnCode;
  vnp_Params['vnp_Locale'] = locale;
  vnp_Params['vnp_CurrCode'] = currCode;
  vnp_Params['vnp_TxnRef'] = orderId;
  vnp_Params['vnp_OrderInfo'] = 'Thanh toan cho ma GD:' + orderId;
  vnp_Params['vnp_OrderType'] = 'other';
  vnp_Params['vnp_Amount'] = amount * 100;
  vnp_Params['vnp_ReturnUrl'] = returnUrl;
  vnp_Params['vnp_IpAddr'] = ipAddr;
  vnp_Params['vnp_CreateDate'] = createDate;
  if(bankCode !== null && bankCode !== ''){
    vnp_Params['vnp_BankCode'] = bankCode;
  }

  vnp_Params = sortObject(vnp_Params);

  let querystring = require('qs');
  let signData = querystring.stringify(vnp_Params, { encode: false });
  let crypto = require("crypto");     
  let hmac = crypto.createHmac("sha512", secretKey);
  let signed = hmac.update(new Buffer(signData, 'utf-8')).digest("hex"); 
  vnp_Params['vnp_SecureHash'] = signed;
  vnpUrl += '?' + querystring.stringify(vnp_Params, { encode: false });

  res.redirect(vnpUrl);
}

export const paymentVNPayResult = async (req: Request, res: Response) => {
  let vnp_Params = req.query;

  let secureHash = vnp_Params['vnp_SecureHash'];

  delete vnp_Params['vnp_SecureHash'];
  delete vnp_Params['vnp_SecureHashType'];

  vnp_Params = sortObject(vnp_Params);

  const apiPayment = await getApiPayment();

  let secretKey = `${apiPayment.vnPayHashSecret}`;

  let querystring = require('qs');
  let signData = querystring.stringify(vnp_Params, { encode: false });
  let crypto = require("crypto");     
  let hmac = crypto.createHmac("sha512", secretKey);
  let signed = hmac.update(new Buffer(signData, 'utf-8')).digest("hex");     

  if(secureHash === signed){
    const txnParts = String(vnp_Params['vnp_TxnRef'] || '').split('-');
    const phone = txnParts[0] || '';
    const orderCode = txnParts.length >= 3 ? txnParts.slice(1, -1).join('-') : (txnParts[1] || '');
    const responseCode = String(vnp_Params['vnp_ResponseCode'] || '');

    // Chỉ xác nhận đã thanh toán khi VNPay trả mã thành công '00'
    if (responseCode === '00') {
      const paidOrder: any = await Order.findOne({
        phone: phone,
        code: orderCode,
        deleted: false
      });

      if (paidOrder && paidOrder.paymentStatus !== 'paid') {
        const orderTotal = Number(paidOrder.total || 0);
        const prevPaid = Number(paidOrder.paidAmount || 0);
        const paidNow = Math.max(0, orderTotal - prevPaid) || orderTotal;
        paidOrder.paymentStatus = 'paid';
        paidOrder.paidAmount = orderTotal;
        if (!Array.isArray(paidOrder.paymentLogs)) {
          paidOrder.paymentLogs = [];
        }
        paidOrder.paymentLogs.push({
          amount: paidNow,
          paymentMethod: 'vnpay',
          note: prevPaid > 0
            ? 'Tất toán công nợ trực tuyến qua VNPay'
            : 'Thanh toán trực tuyến thành công qua VNPay',
          receivedAt: new Date(),
          receivedByName: 'VNPay Gateway'
        });
        await paidOrder.save();

        // Tích điểm theo số tiền vừa thanh toán
        if (paidOrder.userId) {
          await addPointByAmount(String(paidOrder.userId), paidNow);
        } else if (paidOrder.phone) {
          const matchedAcc: any = await AccountUser.findOne({ phone: paidOrder.phone, deleted: false }).select("_id").lean();
          if (matchedAcc) await addPointByAmount(String(matchedAcc._id), paidNow);
        }
      }
    }

    const settingGeneral = await getGeneral();

    res.redirect(`${settingGeneral.domainWebsite}/order/success?orderCode=${orderCode}&phone=${phone}`);
  } else{
    res.render('success', {code: '97'})
  }
}

export const exportPdf = async (req: Request, res: Response) => {
  const { orderCode, phone } = req.query;
  
  const orderDetail = await Order.findOne({
    code: orderCode,
    phone: phone,
    deleted: false
  });

  if(!orderDetail) {
    res.redirect("/");
    return;
  }

  const css = fs.readFileSync("public/client/assets/css/invoice.css", "utf8");

  // Render PUG sang HTML
  const renderedHtml = await renderFile('views/client/pages/invoice.pug', {
    orderDetail: orderDetail
  });

  const html = `
    <style>${css}</style>
    ${renderedHtml}
  `;

  const { default: puppeteer } = await import("puppeteer");
  
  // Tạo PDF từ HTML sử dụng Puppeteer
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });

  let pdfBuffer: Uint8Array;
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    pdfBuffer = await page.pdf({ format: "A4" });
  } finally {
    await browser.close();
  }

  // Gửi file PDF về client
  res.setHeader('Content-Type', 'application/pdf'); // Thiết lập header để trình duyệt nhận biết đây là file PDF
  res.setHeader('Content-Disposition', `attachment; filename=invoice_${orderCode}.pdf`); // Thiết lập tên file khi tải về
  res.send(pdfBuffer); // Gửi buffer PDF về client
}

function sortObject(obj: any) {
  let sorted: any = {};
  let str: string[] = [];
  for (let key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      str.push(encodeURIComponent(key));
    }
  }
  str.sort();
  for (let i = 0; i < str.length; i++) {
    const decodedKey = decodeURIComponent(str[i]);
    sorted[str[i]] = encodeURIComponent(obj[decodedKey]).replace(/%20/g, "+");
  }
  return sorted;
}