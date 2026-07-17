// Quick test script to check if login endpoint works
const axios = require('axios');

async function testLogin() {
  try {
    console.log('Testing login endpoint...');
    const response = await axios.post('http://localhost:5000/api/auth/login', {
      username: 'purchasing',
      password: 'purchasing123'
    });
    console.log('✅ Login successful!');
    console.log('Response:', response.data);
  } catch (error) {
    if (error.code === 'ECONNREFUSED') {
      console.error('❌ Server tidak berjalan di port 5000');
      console.error('Jalankan: npm run server');
    } else if (error.response) {
      console.error('❌ Login failed:', error.response.data);
    } else {
      console.error('❌ Error:', error.message);
    }
  }
}

testLogin();

