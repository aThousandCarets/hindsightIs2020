/* Live Koban bind-ts policy loader for Hindsight client controllers. */
import * as shareCopy from "./koban_gen/share_copy_fsm.mjs";
import * as releaseBanner from "./koban_gen/release_banner_policy.mjs";

const host = typeof window !== "undefined" ? window : globalThis;
host.HindsightKobanPolicies = Object.freeze({
  ...(host.HindsightKobanPolicies || {}),
  shareCopy,
  releaseBanner,
});
