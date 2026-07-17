// Quick script to check if server is running
const http = require('http');

console.log('Checking if server is running on port 5000...');

const req = http.get('http://localhost:5000/api/health', (res) => {
  let data = '';
  res.on('data', (chunk) => { data += chunk; });
  res.on('end', () => {
    console.log('✅ Server is running!');
    console.log('Response:', data);
    process.exit(0);
  });
});

req.on('error', (err) => {
  if (err.code === 'ECONNREFUSED') {
    console.log('❌ Server is NOT running on port 5000');
    console.log('   Please run: npm run server');
    console.log('   Or double-click: START_SERVER.bat');
  } else {
    console.log('❌ Error:', err.message);
  }
  process.exit(1);
});

req.setTimeout(2000, () => {
  console.log('❌ Connection timeout - server might not be running');
  req.destroy();
  process.exit(1);
});

