import { Router } from "express";
import * as orderController from "../../controllers/admin/order.controller";
import * as reconciliationController from "../../controllers/admin/order-reconciliation.controller";
import { checkPermission } from "../../middlewares/admin/authenticate.middleware";

const router = Router();

router.get("/", orderController.list);
router.get("/list", orderController.list);
router.get("/reconciliation", checkPermission("order-reconciliation-report"), reconciliationController.reconciliationPage);
router.get("/reconciliation/export-cashflow", checkPermission("order-reconciliation-report"), reconciliationController.exportCashflowCSV);

router.get("/pos", orderController.pos);
router.post("/pos/create", orderController.createPosPost);
router.get("/api/search-products", orderController.searchProducts);
router.get("/api/available-imeis/:variantId", orderController.availableImeis);

router.get("/print/:id", orderController.printInvoice);

router.get("/edit/:id", orderController.edit);
router.patch("/bulk-update", orderController.bulkUpdatePatch);
router.patch("/edit/:id", orderController.editPatch);
router.patch("/return/:id", orderController.returnOrderPatch);
router.patch("/installment/:id", orderController.updateInstallmentInfo);
router.patch("/settle-installment/:id", orderController.settleInstallment);
router.patch("/collect-debt/:id", orderController.collectDebtPatch);

router.patch("/delete/:id", checkPermission("order-delete"), orderController.deletePatch);

router.get("/export/csv", orderController.exportCSV);

export default router;
