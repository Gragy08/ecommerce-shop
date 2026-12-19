import { Router } from "express";
import multer from "multer";
import * as inventoryController from "../../controllers/admin/inventory.controller";
import { checkPermission } from "../../middlewares/admin/authenticate.middleware";

const router = Router();
const uploadCsv = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

// Tồn kho
router.get("/", checkPermission("inventory-list"), inventoryController.list);
router.get("/list", checkPermission("inventory-list"), inventoryController.list);
router.get("/print", checkPermission("inventory-list"), inventoryController.printInventory);
router.get("/items/:variantId", checkPermission("inventory-list"), inventoryController.variantItemsJson);
router.patch("/item/change-status/:id", checkPermission("inventory-role"), inventoryController.changeItemStatus);

// Phiếu nhập kho
router.get("/receipt", checkPermission("stock-receipt-list"), inventoryController.receiptList);
router.get("/receipt/create", checkPermission("stock-receipt-create"), inventoryController.createReceipt);
router.get("/receipt/csv-template", checkPermission("stock-receipt-create"), inventoryController.downloadReceiptCsvTemplate);
router.post("/receipt/parse-csv", checkPermission("stock-receipt-create"), uploadCsv.single("file"), inventoryController.parseReceiptCsvPost);
router.post("/receipt/create", checkPermission("stock-receipt-create"), inventoryController.createReceiptPost);
router.get("/receipt/detail/:id", checkPermission("stock-receipt-list"), inventoryController.receiptDetail);
router.patch("/receipt/delete/:id", checkPermission("stock-receipt-delete"), inventoryController.deleteReceiptPatch);

// Tra cứu IMEI
router.get("/tracker", checkPermission("inventory-tracker"), inventoryController.trackerPage);

export default router;
