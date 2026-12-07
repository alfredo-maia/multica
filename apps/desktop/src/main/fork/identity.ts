import { app } from "electron";
import { join } from "path";

// Imported by both replaced modules, so it runs before the body of index.ts:
// this app has its own name, data folder and single-instance lock, and leaves
// multica:// links to the official app installed next to it.

export const FORK_APP_NAME = "Multica PDCA";

app.setName(FORK_APP_NAME);
app.setPath("userData", join(app.getPath("appData"), FORK_APP_NAME));
app.setName = () => {};
app.setAsDefaultProtocolClient = () => false;
