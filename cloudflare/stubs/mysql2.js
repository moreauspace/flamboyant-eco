function unavailable() {
  throw new Error("mysql2 is not available on Cloudflare Workers");
}

module.exports = {
  createPool: unavailable,
  createConnection: unavailable,
};
