import { Router } from "express";
import * as orderController from "../../controllers/admin/order.controller";
import * as reconciliationController from "../../controllers/admin/order-reconciliation.controller";
import { checkPermission, checkAnyPermission } from "../../middlewares/admin/authenticate.middleware";

const router = Router();

router.get("/", checkPermission("order-list"), orderController.list);
router.get("/list", checkPermission("order-list"), orderController.list);
router.get("/reconciliation", checkPermission("order-reconciliation-report"), reconciliationController.reconciliationPage);
router.get("/reconciliation/export-cashflow", checkPermission("order-reconciliation-report"), reconciliationController.exportCashflowCSV);

router.get("/pos", checkPermission("order-pos"), orderController.pos);
router.post("/pos/create", checkPermission("order-pos"), orderController.createPosPost);
router.get("/api/search-products", checkAnyPermission(["order-pos", "order-edit", "wholesale-order-create"]), orderController.searchProducts);
router.get("/api/available-imeis/:variantId", checkAnyPermission(["order-pos", "order-edit", "wholesale-order-create"]), orderController.availableImeis);

router.get("/print/:id", checkAnyPermission(["order-list", "order-edit", "order-pos", "wholesale-order-create"]), orderController.printInvoice);

router.get("/edit/:id", checkPermission("order-edit"), orderController.edit);
router.patch("/bulk-update", checkPermission("order-edit"), orderController.bulkUpdatePatch);
router.patch("/edit/:id", checkPermission("order-edit"), orderController.editPatch);
router.patch("/return/:id", checkPermission("order-edit"), orderController.returnOrderPatch);
router.patch("/installment/:id", checkPermission("order-edit"), orderController.updateInstallmentInfo);
router.patch("/settle-installment/:id", checkPermission("order-edit"), orderController.settleInstallment);
router.patch("/collect-debt/:id", checkAnyPermission(["order-edit", "wholesale-debt-manage"]), orderController.collectDebtPatch);

router.patch("/delete/:id", checkPermission("order-delete"), orderController.deletePatch);

router.get("/export/csv", checkAnyPermission(["order-list", "order-reconciliation-report"]), orderController.exportCSV);

export default router;
