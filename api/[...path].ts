// The only Vercel function. Keep handlers/helpers outside api/ so adding an
// endpoint doesn't consume another function on the Hobby plan.
export { default } from "../server/router.js";
