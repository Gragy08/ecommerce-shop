import { pointConfig } from "../configs/variable.config";
import AccountUser from "../models/account-user.model";
import Order from "../models/order.model";

export const addPointByAmount = async (userId: string, amount: number): Promise<number> => {
  if (!userId || !amount || amount <= 0) return 0;
  const pointEarned = Math.floor(amount / pointConfig.MONEY_PER_POINT);
  if (pointEarned <= 0) return 0;

  await AccountUser.updateOne(
    {
      _id: userId,
      deleted: false,
      status: "active"
    },
    {
      $inc: {
        totalPoint: pointEarned
      }
    }
  );
  return pointEarned;
};

export const addPointAfterPayment = async (orderCode: string) => {
  const order: any = await Order.findOne({
    code: orderCode,
    deleted: false
  });
  if(order && order.userId) {
    await addPointByAmount(String(order.userId), Number(order.total || 0));
  }
};