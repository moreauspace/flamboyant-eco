# 🧪 Multi-Account Test Guide

## Overview
This guide explains how to test multiple accounts simultaneously to verify backend synchronization and cross-account functionality.

## 🚀 Quick Start

### Option 1: React Test Page (Recommended)
1. Make sure both servers are running:
   - Backend: `npm run server` (port 5000)
   - Frontend: `cd client && npm start` (port 3000)

2. Open the test page:
   - Navigate to: `http://localhost:3000/test-accounts`
   - Or click "🧪 Test Multiple Accounts" link on the login page
   - Or run: `OPEN_MULTI_ACCOUNTS.bat` and choose option 1

3. Click on account cards or "Open All Accounts" button

### Option 2: Standalone HTML Page
1. Double-click `OPEN_MULTI_ACCOUNTS.bat`
2. Choose option 2
3. The HTML page will open in your browser

## 📋 Available Accounts

| Account | Username | Password |
|---------|----------|----------|
| **Purchasing** | `purchasing` | `purchasing123` |
| **Sales** | `sales` | `sales123` |
| **Accounting** | `accounting` | `accounting123` |
| **Manager** | `manager` | `manager123` |

## 🎯 Features

### React Test Page (`/test-accounts`)
- ✅ Visual account cards with color coding
- ✅ Click individual cards to open one window
- ✅ "Open All Accounts" button opens all 4 windows at once
- ✅ Auto-login attempts for each account
- ✅ Window status tracking (shows which windows are open)
- ✅ Random window positioning to avoid overlap
- ✅ Close all windows button

### Standalone HTML Page (`test-multi-accounts.html`)
- ✅ Works without React server
- ✅ Opens multiple browser windows
- ✅ Auto-login with credentials
- ✅ Simple interface

## 🔧 How It Works

1. **Window Opening**: Each account opens in a separate browser window
2. **Auto-Login**: The system attempts to automatically fill and submit login forms
3. **Window Management**: Windows are tracked and can be closed individually or all at once
4. **Synchronization Testing**: Use multiple windows to test:
   - Data synchronization between accounts
   - Real-time updates
   - Role-based access control
   - Concurrent operations

## 💡 Usage Tips

1. **Allow Popups**: Make sure your browser allows popups for localhost
2. **Check Console**: If auto-login fails, check browser console for credentials
3. **Manual Login**: If auto-login doesn't work, you can manually login in each window
4. **Window Positioning**: Windows are positioned randomly to avoid overlap
5. **Testing Scenarios**:
   - Open Purchasing and Sales to test stock synchronization
   - Open Accounting to verify cashflow updates
   - Open Manager to see all modules
   - Test concurrent data entry from multiple accounts

## ⚠️ Troubleshooting

### Auto-login not working?
- Check browser console for credentials
- Manually login in each window
- Make sure React dev server is running (for React test page)

### Windows not opening?
- Check browser popup blocker settings
- Allow popups for localhost
- Try the standalone HTML version

### Can't access test page?
- Make sure React dev server is running on port 3000
- Check that backend server is running on port 5000
- Try accessing directly: `http://localhost:3000/test-accounts`

## 📝 Notes

- Each window maintains its own session
- Windows are independent - closing one doesn't affect others
- Auto-login may not work due to browser security (CORS)
- Credentials are logged to console if auto-login fails
- Use this tool to test real-time synchronization between accounts
