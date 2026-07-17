const { createProxyMiddleware } = require('http-proxy-middleware');

module.exports = function(app) {
  app.use(
    '/api',
    createProxyMiddleware({
      target: 'http://localhost:5000',
      changeOrigin: true,
      secure: false,
      logLevel: 'debug',
      onProxyReq: (proxyReq, req, res) => {
        console.log('[PROXY]', req.method, req.url, '-> http://localhost:5000' + req.url);
      },
      onProxyRes: (proxyRes, req, res) => {
        console.log('[PROXY] Response:', proxyRes.statusCode, req.url);
      },
      onError: (err, req, res) => {
        console.error('[PROXY ERROR]', err.message);
        console.error('[PROXY ERROR] Make sure server is running on port 5000');
        if (!res.headersSent) {
          res.status(500).json({ error: 'Proxy error: ' + err.message });
        }
      }
    })
  );
};

