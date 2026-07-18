const { createProxyMiddleware } = require('http-proxy-middleware');

module.exports = function (app) {
  // http-proxy-middleware v3: use pathFilter so "/api" is NOT stripped from the path
  app.use(
    createProxyMiddleware({
      target: 'http://localhost:5000',
      changeOrigin: true,
      secure: false,
      pathFilter: '/api',
      on: {
        proxyReq(proxyReq, req) {
          console.log('[PROXY]', req.method, req.originalUrl, '-> http://localhost:5000' + req.originalUrl);
        },
        proxyRes(proxyRes, req) {
          console.log('[PROXY] Response:', proxyRes.statusCode, req.originalUrl);
        },
        error(err, req, res) {
          console.error('[PROXY ERROR]', err.message);
          console.error('[PROXY ERROR] Make sure server is running on port 5000');
          if (res && !res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Proxy error: ' + err.message }));
          }
        },
      },
    })
  );
};
