// Direct test of login endpoint
const axios = require('axios');

async function testLogin() {
  console.log('Testing login endpoint directly...\n');
  
  try {
    const response = await axios.post('http://localhost:5000/api/auth/login', {
      username: 'purchasing',
      password: 'purchasing123'
    }, {
      timeout: 5000,
      headers: {
        'Content-Type': 'application/json'
      }
    });
    
    console.log('✅ SUCCESS!');
    console.log('Status:', response.status);
    console.log('Response:', JSON.stringify(response.data, null, 2));
  } catch (error) {
    if (error.code === 'ECONNREFUSED') {
      console.log('❌ ERROR: Server tidak berjalan di port 5000');
      console.log('   Jalankan: npm run server');
    } else if (error.response) {
      console.log('❌ ERROR: Server responded with error');
      console.log('Status:', error.response.status);
      console.log('Data:', error.response.data);
    } else if (error.request) {
      console.log('❌ ERROR: No response from server');
      console.log('Request:', error.request);
    } else {
      console.log('❌ ERROR:', error.message);
    }
  }
}

testLogin();

