import { createKiteService } from "./service.mjs";

const port = Number(process.env.PORT || 8812);
const server = createKiteService();
server.listen(port, "0.0.0.0", () => console.log(`Kite service on port ${port}`));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));
