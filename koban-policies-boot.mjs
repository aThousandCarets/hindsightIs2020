/* Live Koban bind-ts policy loader for Hindsight client controllers. */
import * as shareCopy from "./koban_gen/share_copy_fsm.mjs";
import * as releaseBanner from "./koban_gen/release_banner_policy.mjs";
import * as feedbackSubmit from "./koban_gen/feedback_submit_policy.mjs";
import * as shareCard from "./koban_gen/share_card_policy.mjs";
import * as gridCell from "./koban_gen/grid_cell_policy.mjs";
import * as feedbackRedact from "./koban_gen/feedback_redact_policy.mjs";
import * as mazeSearch from "./koban_gen/maze_search_policy.mjs";
import * as feedbackCtrl from "./koban_gen/feedback_ctrl_policy.mjs";
import * as appSelect from "./koban_gen/app_select_policy.mjs";
import * as statusClient from "./koban_gen/status_client_policy.mjs";
import * as fogReveal from "./koban_gen/fog_reveal_fsm.mjs";
import * as feedbackDom from "./koban_gen/feedback_dom_policy.mjs";
import * as prefs from "./koban_gen/prefs_policy.mjs";
import * as gameReveal from "./koban_gen/game_reveal_policy.mjs";
import * as releaseNotice from "./koban_gen/release_notice_policy.mjs";
import * as statusSchema from "./koban_gen/status_schema_policy.mjs";
import * as dailyStreak from "./koban_gen/daily_streak_policy.mjs";
import * as pwaSw from "./koban_gen/pwa_sw_policy.mjs";

const host = typeof window !== "undefined" ? window : globalThis;
host.HindsightKobanPolicies = Object.freeze({
  ...(host.HindsightKobanPolicies || {}),
  shareCopy,
  releaseBanner,
  feedbackSubmit,
  shareCard,
  gridCell,
  feedbackRedact,
  mazeSearch,
  feedbackCtrl,
  appSelect,
  statusClient,
  fogReveal,
  feedbackDom,
  prefs,
  gameReveal,
  releaseNotice,
  statusSchema,
  dailyStreak,
  pwaSw,
});
