import { Router } from "express";
import * as wholesaleController from "../../controllers/admin/wholesale.controller";
import * as debtController from "../../controllers/admin/debt.controller";
import { checkPermission } from "../../middlewares/admin/authenticate.middleware";

const router = Router();

router.get("/list", checkPermission("wholesale-registration-list"), wholesaleController.dealerList);

// Quản lý công nợ đại lý tập trung & dòng tiền (BR-11)
router.get("/debt", checkPermission("wholesale-debt-manage"), debtController.debtDashboard);
router.get("/debt/dealer/:userId", checkPermission("wholesale-debt-manage"), debtController.dealerStatementJson);
router.post("/debt/collect/:userId", checkPermission("wholesale-debt-manage"), debtController.quickCollectFifoPost);
router.patch("/debt/credit-config/:userId", checkPermission("wholesale-debt-manage"), debtController.updateDealerCreditConfigPatch);

// Lên đơn hàng sỉ (Đại lý)
router.get("/orders/create", checkPermission("wholesale-order-create"), wholesaleController.wholesaleOrderCreate);
router.post("/orders/create", checkPermission("wholesale-order-create"), wholesaleController.wholesaleOrderCreatePost);
router.get("/api/dealers", checkPermission("wholesale-order-create"), wholesaleController.searchApprovedDealers);
router.get("/api/search-products", checkPermission("wholesale-order-create"), wholesaleController.searchWholesaleProducts);
router.get("/api/available-imeis/:variantId", checkPermission("wholesale-order-create"), wholesaleController.availableWholesaleImeis);

router.get("/registrations", checkPermission("wholesale-registration-list"), wholesaleController.registrationList);

router.get("/registrations/create", checkPermission("wholesale-approval"), wholesaleController.registrationCreate);

router.post("/registrations/create", checkPermission("wholesale-approval"), wholesaleController.registrationCreatePost);

router.patch("/registrations/approve/:id", checkPermission("wholesale-approval"), wholesaleController.approveRegistrationPatch);

router.patch("/registrations/reject/:id", checkPermission("wholesale-approval"), wholesaleController.rejectRegistrationPatch);

router.patch("/registrations/delete/:id", checkPermission("wholesale-approval"), wholesaleController.deleteRegistrationPatch);

router.patch("/revoke/:id", checkPermission("wholesale-approval"), wholesaleController.revokeDealerPatch);

router.get("/settings", checkPermission("wholesale-setting"), wholesaleController.settings);

router.patch("/settings", checkPermission("wholesale-setting"), wholesaleController.settingsPatch);

export default router;
