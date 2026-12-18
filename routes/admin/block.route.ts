import { Router } from "express";
import * as blockController from "../../controllers/admin/block.controller";
import { checkPermission } from "../../middlewares/admin/authenticate.middleware";

const router = Router();
router.use(checkPermission("block-role"));

router.get('/list', blockController.list);

router.get('/create', blockController.create);

router.post('/create', blockController.createPost);

router.get('/edit/:id', blockController.edit);

router.patch('/edit/:id', blockController.editPatch);

export default router;