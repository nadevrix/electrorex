import { toGateway, type GatewayEnv } from "../../../toGateway.js";

export const onRequest: PagesFunction<GatewayEnv> = ({ request, env }) => toGateway(request as unknown as Request, env);
