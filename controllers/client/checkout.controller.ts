import { Request, Response } from 'express';
import { getDealerCreditProfile } from '../../helpers/credit.helper';

export const checkout = async (req: Request, res: Response) => {
  const isWholesale = Boolean(res.locals.isWholesale);
  let dealerCredit = null;
  if (isWholesale && res.locals.accountUser?.id) {
    dealerCredit = await getDealerCreditProfile(String(res.locals.accountUser.id));
  }
  res.render("client/pages/checkout", {
    pageTitle: "Đặt hàng",
    isWholesale,
    dealerCredit
  });
};