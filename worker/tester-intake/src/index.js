// Sixways tester intake — platform wrapper.
// The page is imported as a text module (see the "rules" section of
// wrangler.jsonc) so the built page stays a single visible artifact;
// all logic lives in handler.js.
import pageHtml from "./page.html";
import { handleRequest } from "./handler.js";

export default {
  async fetch(request, env) {
    return handleRequest(request, env, pageHtml);
  },
};
