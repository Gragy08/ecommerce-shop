import { Request, Response } from 'express';
import CategoryProduct from '../../models/category-product.model';
import slugify from 'slugify';
import { buildCategoryTree } from '../../helpers/category.helper';
import { pathAdmin } from '../../configs/variable.config';
import Product from '../../models/product.model';
import { logAdminAction } from '../../helpers/log.helper';
import AttributeProduct from '../../models/attribute-product.model';
import { Parser } from 'json2csv';
import Papa from 'papaparse';
import { generateRandomString } from '../../helpers/generate.helper';
import { pingGoogleSitemap } from '../../helpers/ping-google.helper';
import { syncProductVariants, resolveUniqueProductSku } from '../../helpers/variant.helper';


export const category = async (req: Request, res: Response) => {
  const find: {
    deleted: boolean,
    search?: RegExp
  } = {
    deleted: false
  };

  if(req.query.keyword) {
    const keyword = slugify(`${req.query.keyword}`, {
      replacement: " ",
      lower: true
    });
    const keywordRegex = new RegExp(keyword, "i");
    find.search = keywordRegex;
  }

  // Phân trang
  const limitItems = 20;
  let page = 1;
  if(req.query.page && parseInt(`${req.query.page}`) > 0) {
    page = parseInt(`${req.query.page}`);
  }
  const totalRecord = await CategoryProduct.countDocuments(find);
  const totalPage = Math.ceil(totalRecord/limitItems);
  const skip = (page - 1) * limitItems;
  const pagination = {
    totalRecord: totalRecord,
    totalPage: totalPage,
    skip: skip
  };
  // Hết Phân trang

  const recordList: any = await CategoryProduct
    .find(find)
    .sort({
      createdAt: "desc"
    })
    .limit(limitItems)
    .skip(skip)

  for (const item of recordList) {
    if(item.parent) {
      const parent = await CategoryProduct.findOne({
        _id: item.parent
      })

      item["parentName"] = parent?.name;
    }
  }

  res.render("admin/pages/product-category", {
    pageTitle: "Quản lý danh mục sản phẩm",
    recordList: recordList,
    pagination: pagination
  });
}

export const createCategory = async (req: Request, res: Response) => {
  const categoryList = await CategoryProduct.find({});

  const categoryTree = buildCategoryTree(categoryList);

  res.render("admin/pages/product-create-category", {
    pageTitle: "Tạo danh mục sản phẩm",
    categoryList: categoryTree
  });
}

export const createCategoryPost = async (req: Request, res: Response) => {
  try {
    const existSlug = await CategoryProduct.findOne({
      slug: req.body.slug
    })

    if(existSlug) {
      res.json({
        code: "error",
        message: "Đường dẫn đã tồn tại!"
      })
      return;
    }

    req.body.search = slugify(`${req.body.name}`, {
      replacement: " ",
      lower: true
    });

    const newRecord = new CategoryProduct(req.body);
    await newRecord.save();

    res.json({
      code: "success",
      message: "Tạo danh mục thành công!"
    })
  } catch (error) {
    res.json({
      code: "error",
      message: "Dữ liệu không hợp lệ!"
    })
  }
}

export const editCategory = async (req: Request, res: Response) => {
  try {
    const categoryList = await CategoryProduct.find({});

    const categoryTree = buildCategoryTree(categoryList);

    const id = req.params.id;

    const categoryDetail = await CategoryProduct.findOne({
      _id: id,
      deleted: false
    })

    if(!categoryDetail) {
      res.redirect(`/${pathAdmin}/product/category`);
      return;
    }

    res.render("admin/pages/product-edit-category", {
      pageTitle: "Chỉnh sửa danh mục sản phẩm",
      categoryList: categoryTree,
      categoryDetail: categoryDetail
    });
  } catch (error) {
    res.redirect(`/${pathAdmin}/product/category`);
  }
}

export const editCategoryPatch = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    const existSlug = await CategoryProduct.findOne({
      _id: { $ne: id }, // Loại trừ bản ghi có _id trùng với id truyền vào
      slug: req.body.slug
    })

    if(existSlug) {
      res.json({
        code: "error",
        message: "Đường dẫn đã tồn tại!"
      })
      return;
    }

    req.body.search = slugify(`${req.body.name}`, {
      replacement: " ",
      lower: true
    });

    await CategoryProduct.updateOne({
      _id: id,
      deleted: false
    }, req.body)

    res.json({
      code: "success",
      message: "Cập nhật thành công!"
    })
  } catch (error) {
    res.json({
      code: "error",
      message: "Dữ liệu không hợp lệ!"
    })
  }
}

export const deleteCategoryPatch = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    await CategoryProduct.updateOne({
      _id: id
    }, {
      deleted: true,
      deletedAt: Date.now()
    })

    res.json({
      code: "success",
      message: "Xóa danh mục thành công!"
    })
  } catch (error) {
    res.json({
      code: "error",
      message: "Id không hợp lệ!"
    })
  }
}

export const create = async (req: Request, res: Response) => {
  const categoryList = await CategoryProduct.find({
    deleted: false
  });

  const categoryTree = buildCategoryTree(categoryList);

  const attributeList = await AttributeProduct.find({
    deleted: false
  });

  // Danh sách sản phẩm
  const productList = await Product
    .find({
      deleted: false,
      status: "active"
    })
    .sort({
      position: "desc"
    })
    .select("id name")
    .lean();
  // Hết Danh sách sản phẩm

  res.render("admin/pages/product-create", {
    pageTitle: "Tạo sản phẩm",
    categoryList: categoryTree,
    attributeList: attributeList,
    productList: productList
  });
}

export const createPost = async (req: Request, res: Response) => {
  try {
    const existSlug = await Product.findOne({
      slug: req.body.slug
    })

    if(existSlug) {
      res.json({
        code: "error",
        message: "Đường dẫn đã tồn tại!"
      })
      return;
    }

    if(req.body.position) {
      req.body.position = parseInt(req.body.position);
    } else {
      // Nếu không truyền position -> lấy position lớn nhất + 1
      const recordMaxPosition = await Product
        .findOne({})
        .sort({
          position: "desc"
        });
      if(recordMaxPosition && recordMaxPosition.position) {
        req.body.position = recordMaxPosition.position + 1;
      } else {
        req.body.position = 1;
      }
    }

    req.body.category = JSON.parse(req.body.category);

    req.body.images = JSON.parse(req.body.images);

    req.body.search = slugify(`${req.body.name}`, {
      replacement: " ",
      lower: true
    });

    if(req.body.priceWholeSale) {
      req.body.priceWholeSale = parseInt(req.body.priceWholeSale);
    }

    if(req.body.priceOld) {
      req.body.priceOld = parseInt(req.body.priceOld);
    }

    if(req.body.priceNew) {
      req.body.priceNew = parseInt(req.body.priceNew);
      req.body.discount = Math.floor(((req.body.priceOld - req.body.priceNew) / req.body.priceOld) * 100);
    } else {
      req.body.priceNew = req.body.priceOld;
      req.body.discount = 0;
    }

    if(req.body.stock) {
      req.body.stock = parseInt(req.body.stock);
    }
    if(req.body.purchasePrice) {
      req.body.purchasePrice = parseInt(req.body.purchasePrice) || 0;
    }
    if(req.body.warrantyMonths) {
      req.body.warrantyMonths = parseInt(req.body.warrantyMonths) || 12;
    }
    if(!req.body.inventoryType) {
      req.body.inventoryType = "quantity";
    }

    req.body.attributes = JSON.parse(req.body.attributes);

    req.body.variants = JSON.parse(req.body.variants);

    req.body.tags = JSON.parse(req.body.tags);

    req.body.boughtTogether = JSON.parse(req.body.boughtTogether);

    req.body.sku = await resolveUniqueProductSku(req.body.name);

    // Thêm SEO mặc định
    req.body.seo = {
      title: req.body.name,
      description: "",
      keywords: req.body.tags || [],
      robots: {
        index: true,
        follow: true,
      },
      og: {
        title: req.body.name,
        description: "",
        image: req.body.images?.[0] || "",
      },
    };
    // Hết Thêm SEO mặc định

    const newRecord = new Product(req.body);
    await newRecord.save();

    const syncedVariants = await syncProductVariants(
      newRecord.id,
      Array.isArray(newRecord.variants) ? newRecord.variants : [],
      {
        name: req.body.name,
        priceOld: req.body.priceOld,
        priceNew: req.body.priceNew,
        priceWholeSale: req.body.priceWholeSale,
        purchasePrice: req.body.purchasePrice,
        stock: req.body.stock,
        status: req.body.status,
        inventoryType: req.body.inventoryType,
        images: req.body.images
      }
    );
    if (syncedVariants.length > 0) {
      const totalStock = syncedVariants
        .filter((v: any) => v.status)
        .reduce((sum: number, v: any) => sum + (Number(v.stock) || 0), 0);
      await Product.updateOne({ _id: newRecord.id }, { variants: syncedVariants, stock: totalStock });
    }

    logAdminAction(req, `Đã tạo sản phẩm: ${req.body.name} (Id: ${newRecord.id})`);

    // Ping Google
    await pingGoogleSitemap();

    res.json({
      code: "success",
      message: "Tạo sản phẩm thành công!"
    })
  } catch (error) {
    res.json({
      code: "error",
      message: "Dữ liệu không hợp lệ!"
    })
  }
}

export const list = async (req: Request, res: Response) => {
  const find: {
    deleted: boolean,
    search?: RegExp
  } = {
    deleted: false
  };

  if(req.query.keyword) {
    const keyword = slugify(`${req.query.keyword}`, {
      replacement: ' ',
      lower: true, // Chữ thường
    })
    const keywordRegex = new RegExp(keyword, "i");
    find.search = keywordRegex;
  }

  // Phân trang
  const limitItems = 20;
  let page = 1;
  if(req.query.page) {
    const currentPage = parseInt(`${req.query.page}`);
    if(currentPage > 0) {
      page = currentPage;
    }
  }
  const totalRecord = await Product.countDocuments(find);
  const totalPage = Math.ceil(totalRecord/limitItems);
  const skip = (page - 1) * limitItems;
  const pagination = {
    skip: skip,
    totalRecord: totalRecord,
    totalPage: totalPage
  };
  // Hết Phân trang

  const recordList: any = await Product
    .find(find)
    .limit(limitItems)
    .skip(skip)
    .sort({
      position: "desc"
    });

  res.render("admin/pages/product-list", {
    pageTitle: "Quản lý sản phẩm",
    recordList: recordList,
    pagination: pagination
  });
}

export const edit = async (req: Request, res: Response) => {
  try {
    const categoryList = await CategoryProduct.find({
      deleted: false
    });

    const categoryTree = buildCategoryTree(categoryList);

    const attributeList = await AttributeProduct.find({
      deleted: false
    });

    const id = req.params.id;

    const productDetail = await Product.findOne({
      _id: id,
      deleted: false
    })

    if(!productDetail) {
      res.redirect(`/${pathAdmin}/product/list`);
      return;
    }

    // Thuộc tính đã chọn
    const attributeNameList: string[] = [];
    productDetail.attributes.forEach(attrId => {
      const attributeInfo = attributeList.find(item => item.id === attrId);
      if(attributeInfo) {
        attributeNameList.push(`${attributeInfo.name}`);
      }
    });

    // Danh sách sản phẩm
    const productList = await Product
      .find({
        _id: { $ne: productDetail.id },
        deleted: false,
        status: "active"
      })
      .sort({
        position: "desc"
      })
      .select("id name")
      .lean();
    // Hết Danh sách sản phẩm

    res.render("admin/pages/product-edit", {
      pageTitle: "Chỉnh sửa sản phẩm",
      categoryList: categoryTree,
      attributeList: attributeList,
      productDetail: productDetail,
      attributeNameList: attributeNameList,
      productList: productList
    });
  } catch (error) {
    console.log(error);
    res.redirect(`/${pathAdmin}/product/list`);
  }
}

export const editPatch = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    const productDetail = await Product.findOne({
      _id: id,
      deleted: false
    })

    if(!productDetail) {
      res.json({
        code: "error",
        message: "Sản phẩm không tồn tại!"
      });
      return;
    }

    const existSlug = await Product.findOne({
      _id: { $ne: id },
      slug: req.body.slug
    })

    if(existSlug) {
      res.json({
        code: "error",
        message: "Đường dẫn đã tồn tại!"
      })
      return;
    }

    if(req.body.position) {
      req.body.position = parseInt(req.body.position);
    } else {
      // Nếu không truyền position -> lấy position lớn nhất + 1
      const recordMaxPosition = await Product
        .findOne({})
        .sort({
          position: "desc"
        });
      if(recordMaxPosition && recordMaxPosition.position) {
        req.body.position = recordMaxPosition.position + 1;
      } else {
        req.body.position = 1;
      }
    }

    req.body.category = JSON.parse(req.body.category);

    req.body.images = JSON.parse(req.body.images);

    req.body.search = slugify(`${req.body.name}`, {
      replacement: " ",
      lower: true
    });

    if(req.body.priceWholeSale) {
      req.body.priceWholeSale = parseInt(req.body.priceWholeSale);
    }

    if(req.body.priceOld) {
      req.body.priceOld = parseInt(req.body.priceOld);
    }

    if(req.body.priceNew) {
      req.body.priceNew = parseInt(req.body.priceNew);
      req.body.discount = Math.floor(((req.body.priceOld - req.body.priceNew) / req.body.priceOld) * 100);
    } else {
      req.body.priceNew = req.body.priceOld;
      req.body.discount = 0;
    }

    if(req.body.stock) {
      req.body.stock = parseInt(req.body.stock);
    }
    if(req.body.purchasePrice !== undefined) {
      req.body.purchasePrice = parseInt(req.body.purchasePrice) || 0;
    }
    if(req.body.warrantyMonths !== undefined) {
      req.body.warrantyMonths = parseInt(req.body.warrantyMonths) || 12;
    }

    req.body.attributes = JSON.parse(req.body.attributes);

    req.body.variants = JSON.parse(req.body.variants);
    req.body.variants = await syncProductVariants(
      id,
      Array.isArray(req.body.variants) ? req.body.variants : [],
      {
        name: req.body.name,
        priceOld: req.body.priceOld,
        priceNew: req.body.priceNew,
        priceWholeSale: req.body.priceWholeSale,
        purchasePrice: req.body.purchasePrice,
        stock: req.body.stock,
        status: req.body.status,
        inventoryType: req.body.inventoryType || productDetail.inventoryType,
        images: req.body.images
      }
    );
    if (req.body.variants.length > 0) {
      req.body.stock = req.body.variants
        .filter((v: any) => v.status)
        .reduce((sum: number, v: any) => sum + (Number(v.stock) || 0), 0);
    }

    req.body.tags = JSON.parse(req.body.tags);

    req.body.boughtTogether = JSON.parse(req.body.boughtTogether);

    if(!productDetail.sku) {
      req.body.sku = await resolveUniqueProductSku(req.body.name, req.params.id);
    }

    await Product.updateOne({
      _id: id,
      deleted: false
    }, req.body);

    logAdminAction(req, `Đã sửa sản phẩm: ${productDetail.name} (Id: ${productDetail.id})`);

    res.json({
      code: "success",
      message: "Cập nhật sản phẩm thành công!"
    })
  } catch (error) {
    console.log(error);
    res.json({
      code: "error",
      message: "Dữ liệu không hợp lệ!"
    });
  }
}

export const deletePatch = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    await Product.updateOne({
      _id: id
    }, {
      deleted: true,
      deletedAt: Date.now(),
    });

    res.json({
      code: "success",
      message: "Xóa sản phẩm thành công!"
    })
  } catch (error) {
    console.log(error);
    res.json({
      code: "error",
      message: "Id không hợp lệ!"
    })
  }
}

export const attribute = async (req: Request, res: Response) => {
  const find: {
    deleted: boolean,
    search?: RegExp
  } = {
    deleted: false
  };

  if(req.query.keyword) {
    const keyword = slugify(`${req.query.keyword}`, {
      replacement: ' ',
      lower: true, // Chữ thường
    })
    const keywordRegex = new RegExp(keyword, "i");
    find.search = keywordRegex;
  }

  // Phân trang
  const limitItems = 20;
  let page = 1;
  if(req.query.page) {
    const currentPage = parseInt(`${req.query.page}`);
    if(currentPage > 0) {
      page = currentPage;
    }
  }
  const totalRecord = await AttributeProduct.countDocuments(find);
  const totalPage = Math.ceil(totalRecord/limitItems);
  const skip = (page - 1) * limitItems;
  const pagination = {
    skip: skip,
    totalRecord: totalRecord,
    totalPage: totalPage
  };
  // Hết Phân trang

  const recordList: any = await AttributeProduct
    .find(find)
    .limit(limitItems)
    .skip(skip)
    .sort({
      createdAt: "desc"
    });

  res.render("admin/pages/product-attribute", {
    pageTitle: "Quản lý thuộc tính sản phẩm",
    recordList: recordList,
    pagination: pagination
  });
}

export const createAttribute = async (req: Request, res: Response) => {
  res.render("admin/pages/product-create-attribute", {
    pageTitle: "Tạo thuộc tính sản phẩm"
  });
}

export const createAttributePost = async (req: Request, res: Response) => {
  try {
    req.body.options = JSON.parse(req.body.options);

    req.body.search = slugify(`${req.body.name}`, {
      replacement: " ",
      lower: true
    });

    const newRecord = new AttributeProduct(req.body);
    await newRecord.save();

    res.json({
      code: "success",
      message: "Tạo thuộc tính thành công!"
    })
  } catch (error) {
    console.error(error);
    res.json({
      code: "error",
      message: "Dữ liệu không hợp lệ!"
    })
  }
}

export const editAttribute = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    const attributeDetail = await AttributeProduct.findOne({
      _id: id,
      deleted: false
    })

    if(!attributeDetail) {
      res.redirect(`/${pathAdmin}/product/attribute`);
      return;
    }

    res.render("admin/pages/product-edit-attribute", {
      pageTitle: "Chỉnh sửa thuộc tính sản phẩm",
      attributeDetail: attributeDetail
    });
  } catch (error) {
    console.log(error);
    res.redirect(`/${pathAdmin}/product/attribute`);
  }
}

export const editAttributePatch = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    req.body.options = JSON.parse(req.body.options);
    
    req.body.search = slugify(req.body.name, {
      replacement: ' ',
      lower: true, // Chữ thường
    })

    await AttributeProduct.updateOne({
      _id: id,
      deleted: false
    }, req.body);

    res.json({
      code: "success",
      message: "Cập nhật thuộc tính thành công!"
    })
  } catch (error) {
    console.log(error);
    res.json({
      code: "error",
      message: "Dữ liệu không hợp lệ!"
    })
  }
}

export const addAttributeOptionPost = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;
    const rawLabel = String(req.body.label || "").trim();
    if (!rawLabel) {
      res.json({
        code: "error",
        message: "Vui lòng nhập tên giá trị thuộc tính!"
      });
      return;
    }

    const attr: any = await AttributeProduct.findOne({
      _id: id,
      deleted: false
    });

    if (!attr) {
      res.json({
        code: "error",
        message: "Thuộc tính không tồn tại!"
      });
      return;
    }

    const rawValue = String(req.body.value || "").trim();
    const optionValue = rawValue || slugify(rawLabel, {
      replacement: '-',
      lower: true,
      locale: 'vi',
      strict: true
    }) || rawLabel;

    const options = Array.isArray(attr.options) ? attr.options : [];
    const exists = options.some(
      (o: any) =>
        String(o.label || "").trim().toLowerCase() === rawLabel.toLowerCase() ||
        String(o.value || "").trim().toLowerCase() === optionValue.toLowerCase()
    );

    if (exists) {
      res.json({
        code: "error",
        message: `Giá trị "${rawLabel}" đã tồn tại trong thuộc tính "${attr.name}"!`
      });
      return;
    }

    const newOption = { label: rawLabel, value: optionValue };
    options.push(newOption);
    attr.options = options;
    await attr.save();

    res.json({
      code: "success",
      message: `Đã thêm giá trị "${rawLabel}" vào "${attr.name}"!`,
      option: newOption
    });
  } catch (error) {
    console.log(error);
    res.json({
      code: "error",
      message: "Không thể thêm giá trị thuộc tính!"
    });
  }
}

export const deleteAttributePatch = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    await AttributeProduct.updateOne({
      _id: id
    }, {
      deleted: true,
      deletedAt: Date.now(),
    });

    res.json({
      code: "success",
      message: "Xóa thuộc tính thành công!"
    })
  } catch (error) {
    console.log(error);
    res.json({
      code: "error",
      message: "Id không hợp lệ!"
    })
  }
}

export const exportCSV = async (req: Request, res: Response) => {
  try {
    const productList = await Product.find().lean();

    // Chuyển JSON sang CSV
    const parser = new Parser();
    let csv = parser.parse(productList);
    csv = '\ufeff' + csv;

    res.header('Content-Type', 'text/csv');
    res.attachment('products.csv');

    res.send(csv);
  } catch (error) {
    console.log(error);
  }
}

export const importCSVPost = async (req: Request, res: Response) => {
  try {
    // Chuyển CSV sang JS
    const result = Papa.parse(`${req.file?.buffer}`, {
      header: true,
      skipEmptyLines: true
    });

    const items: any[] = result.data;

    for (const item of items) {
      item.position = item.position ? parseInt(item.position) : 0;
      item.category = item.category ? JSON.parse(item.category) : [];
      item.priceOld = item.priceOld ? parseInt(item.priceOld) : 0;
      item.priceNew = item.priceNew ? parseInt(item.priceNew) : 0;
      item.stock = item.stock ? parseInt(item.stock) : 0;
      item.attributes = item.attributes ? JSON.parse(item.attributes) : [];
      item.variants = item.variants ? JSON.parse(item.variants) : [];
      item.images = item.images ? JSON.parse(item.images) : [];
      item.view = item.view ? parseInt(item.view) : 0;
      item.tags = item.tags ? JSON.parse(item.tags) : [];
      item.deleted = item.deleted == "true" ? true : false;
      item.deletedAt = item.deletedAt ? new Date(item.deletedAt) : undefined;
      item.createdAt = item.createdAt ? new Date(item.createdAt) : undefined;
      item.updatedAt = item.updatedAt ? new Date(item.updatedAt) : undefined;

      await Product.updateOne({
        _id: item._id
      }, item);
    }

    res.json({
      code: "success",
      message: "Upload file thành công!"
    })
  } catch (error) {
    console.log(error);
    res.json({
      code: "error",
      message: "Dữ liệu không hợp lệ!"
    })
  }
}

export const editSEO = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    const productDetail = await Product.findOne({
      _id: id,
      deleted: false
    })

    if(!productDetail) {
      res.redirect(`/${pathAdmin}/product/list`);
      return;
    }

    const seo = productDetail.seo as {
      title?: string;
      description?: string;
      keywords?: string[];
      robots?: {
        index?: boolean;
        follow?: boolean;
      };
      og?: {
        title?: string;
        description?: string;
        image?: string;
      };
    } || {};
    productDetail.seo = {
      title: seo.title || productDetail.name,
      description: seo.description || "",
      keywords: seo.keywords || [],
      robots: {
        index: seo.robots?.index ?? true,
        follow: seo.robots?.follow ?? true,
      },
      og: {
        title: seo.og?.title || productDetail.name,
        description: seo.og?.description || "",
        image: seo.og?.image || productDetail.images?.[0] || "",
      },
    };

    res.render("admin/pages/product-edit-seo", {
      pageTitle: "Chỉnh sửa SEO sản phẩm",
      productDetail: productDetail,
    });
  } catch (error) {
    console.log(error);
    res.redirect(`/${pathAdmin}/product/list`);
  }
}

export const editSEOPatch = async (req: Request, res: Response) => {
  try {
    const id = req.params.id;

    const productDetail = await Product.findOne({
      _id: id,
      deleted: false,
    });

    if (!productDetail) {
      res.json({
        code: "error",
        message: "Sản phẩm không tồn tại!",
      });
      return;
    }

    const seoTitle = req.body.seoTitle || productDetail.name;
    const seoDescription = req.body.seoDescription || "";
    const seoKeywords = req.body.seoKeywords ? JSON.parse(req.body.seoKeywords) : productDetail.tags;
    const seoRobotsIndex = req.body.seoRobotsIndex == "true" ? true : false;
    const seoRobotsFollow = req.body.seoRobotsFollow === "true" ? true : false;
    const seoOgTitle = req.body.seoOgTitle || seoTitle;
    const seoOgDescription = req.body.seoOgDescription || seoDescription;
    const seoOgImage = req.body.seoOgImage || productDetail.images[0];

    const seoData = {
      title: seoTitle,
      description: seoDescription,
      keywords: seoKeywords,
      robots: {
        index: seoRobotsIndex,
        follow: seoRobotsFollow,
      },
      og: {
        title: seoOgTitle,
        description: seoOgDescription,
        image: seoOgImage,
      },
    };

    await Product.updateOne(
      {
        _id: id,
        deleted: false,
      },
      {
        seo: seoData,
      }
    );

    res.json({
      code: "success",
      message: "Cập nhật SEO sản phẩm thành công!",
    });
  } catch (error) {
    console.log(error);
    res.json({
      code: "error",
      message: "Id không hợp lệ!",
    });
  }
}