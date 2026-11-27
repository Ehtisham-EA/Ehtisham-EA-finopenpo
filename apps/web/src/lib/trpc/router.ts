import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { addonRouters } from "@/lib/addons/installed";
import { router } from "./init";
import { customersRouter } from "./routers/customers";
import { locationsRouter } from "./routers/locations";
import { overviewRouter } from "./routers/overview";
import { expensesRouter } from "./routers/expenses";
import { purchasesRouter } from "./routers/purchases";
import { suppliersRouter } from "./routers/suppliers";
import { staffRouter } from "./routers/staff";
import { stockRouter } from "./routers/stock";
import { dashboardRouter } from "./routers/dashboard";
import { ordersRouter } from "./routers/orders";
import { paymentMethodsRouter } from "./routers/payment-methods";
import { productsRouter } from "./routers/products";
import { transactionsRouter } from "./routers/transactions";

export const appRouter = router({
	products: productsRouter,
	customers: customersRouter,
	orders: ordersRouter,
	transactions: transactionsRouter,
	paymentMethods: paymentMethodsRouter,
	dashboard: dashboardRouter,
	locations: locationsRouter,
	overview: overviewRouter,
	suppliers: suppliersRouter,
	purchases: purchasesRouter,
	expenses: expensesRouter,
	stock: stockRouter,
	staff: staffRouter,
	// Routers contribuídos pelos addons instalados (fiscal, ...)
	...addonRouters,
});

export type AppRouter = typeof appRouter;
export type RouterOutputs = inferRouterOutputs<AppRouter>;
export type RouterInputs = inferRouterInputs<AppRouter>;
