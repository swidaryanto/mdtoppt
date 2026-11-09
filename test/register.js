import { register } from "node:module";

// Production modules cache-bust with `?v=` query strings. Node's resolver
// rejects those specifiers, so strip the query before the test files import.
register("./hooks.js", import.meta.url);
