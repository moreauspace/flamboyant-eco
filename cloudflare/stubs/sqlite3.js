function unavailable() {
  throw new Error("sqlite3 is not available on Cloudflare Workers");
}

module.exports = {
  verbose() {
    return module.exports;
  },
  Database: unavailable,
};
