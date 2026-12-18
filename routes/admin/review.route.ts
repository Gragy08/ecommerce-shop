import { Router } from "express";
import * as reviewController from "../../controllers/admin/review.controller";
import { checkPermission } from "../../middlewares/admin/authenticate.middleware";

const router = Router();
router.use(checkPermission("review-role"));

router.get('/list', reviewController.list);

router.patch('/change-status/:id/:status', reviewController.changeStatusPatch);

export default router;