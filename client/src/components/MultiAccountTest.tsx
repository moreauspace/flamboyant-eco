import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import './MultiAccountTest.css';

interface Account {
  name: string;
  username: string;
  password: string;
  color: string;
}

const accounts: Account[] = [
  { name: 'Purchasing', username: 'purchasing', password: 'purchasing123', color: '#3b82f6' },
  { name: 'Sales', username: 'sales', password: 'sales123', color: '#10b981' },
  { name: 'Accounting', username: 'accounting', password: 'accounting123', color: '#f59e0b' },
  { name: 'Manager', username: 'manager', password: 'manager123', color: '#8b5cf6' },
];

const MultiAccountTest: React.FC = () => {
  const [openedWindows, setOpenedWindows] = useState<Set<string>>(new Set());
  const navigate = useNavigate();

  const openAccountTab = async (account: Account) => {
    const tabName = `account_${account.name.toLowerCase()}`;
    
    // Check if tab already exists
    const existingTab = (window as any)[tabName];
    if (existingTab && !existingTab.closed) {
      existingTab.focus();
      return;
    }

    // Open new tab (using _blank target opens in new tab)
    const newTab = window.open(
      '/login',
      '_blank'
    );

    if (!newTab) {
      alert('Please allow popups to open new tabs.');
      return;
    }

    // Store tab reference
    (window as any)[tabName] = newTab;
    setOpenedWindows(prev => new Set(prev).add(account.name));

    // Wait for tab to load, then auto-login
    const checkTab = setInterval(() => {
      try {
        if (newTab.closed) {
          clearInterval(checkTab);
          setOpenedWindows(prev => {
            const newSet = new Set(prev);
            newSet.delete(account.name);
            return newSet;
          });
          return;
        }

        if (newTab.document && newTab.document.readyState === 'complete') {
          clearInterval(checkTab);
          
          // Wait for React to render
          setTimeout(() => {
            try {
              autoLogin(newTab, account);
            } catch (e) {
              console.error('Auto-login error:', e);
              // Fallback: show credentials
              try {
                (newTab as any).console?.log(`\n=== AUTO-LOGIN CREDENTIALS ===\nUsername: ${account.username}\nPassword: ${account.password}\n============================\n`);
              } catch (consoleError) {
                // Console access failed, credentials shown in main window console
                console.log(`\n=== AUTO-LOGIN CREDENTIALS for ${account.name} ===\nUsername: ${account.username}\nPassword: ${account.password}\n============================\n`);
              }
            }
          }, 2000);
        }
      } catch (e) {
        // Cross-origin or not ready yet
      }
    }, 100);
  };

  const autoLogin = (win: Window, account: Account) => {
    try {
      // Try to find login form elements
      const usernameInput = win.document.querySelector('input[type="text"]') as HTMLInputElement;
      const passwordInput = win.document.querySelector('input[type="password"]') as HTMLInputElement;
      const submitButton = win.document.querySelector('button[type="submit"]') as HTMLButtonElement;

      if (usernameInput && passwordInput) {
        // Fill form
        usernameInput.value = account.username;
        usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
        usernameInput.dispatchEvent(new Event('change', { bubbles: true }));

        passwordInput.value = account.password;
        passwordInput.dispatchEvent(new Event('input', { bubbles: true }));
        passwordInput.dispatchEvent(new Event('change', { bubbles: true }));

        // Trigger React state update by focusing
        usernameInput.focus();
        passwordInput.focus();

        // Submit after a delay
        setTimeout(() => {
          if (submitButton) {
            submitButton.click();
          } else if (usernameInput.form) {
            usernameInput.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          }
        }, 1000);
      } else {
        // Form not ready, log credentials
        try {
          (win as any).console?.log(`\n=== AUTO-LOGIN CREDENTIALS ===\nUsername: ${account.username}\nPassword: ${account.password}\n============================\n`);
        } catch (consoleError) {
          // Console access failed, credentials shown in main window console
          console.log(`\n=== AUTO-LOGIN CREDENTIALS for ${account.name} ===\nUsername: ${account.username}\nPassword: ${account.password}\n============================\n`);
        }
      }
    } catch (e) {
      // Cross-origin restriction
      try {
        (win as any).console?.log(`\n=== AUTO-LOGIN CREDENTIALS ===\nUsername: ${account.username}\nPassword: ${account.password}\n============================\n`);
      } catch (consoleError) {
        // Console access failed, credentials shown in main window console
        console.log(`\n=== AUTO-LOGIN CREDENTIALS for ${account.name} ===\nUsername: ${account.username}\nPassword: ${account.password}\n============================\n`);
      }
    }
  };

  const openAllAccounts = () => {
    accounts.forEach((account, index) => {
      setTimeout(() => {
        openAccountTab(account);
      }, index * 300);
    });
  };

  const closeAllTabs = () => {
    accounts.forEach(account => {
      const tabName = `account_${account.name.toLowerCase()}`;
      const tab = (window as any)[tabName];
      if (tab && !tab.closed) {
        tab.close();
      }
    });
    setOpenedWindows(new Set());
  };

  return (
    <div className="multi-account-test">
      <div className="test-container">
        <h1>CV. Flamboyant Plastik</h1>
        <h2>Multi-Account Test Launcher</h2>
        
        <div className="account-grid">
          {accounts.map((account) => (
            <div
              key={account.name}
              className={`account-card ${openedWindows.has(account.name) ? 'active' : ''}`}
              style={{ borderColor: account.color }}
              onClick={() => openAccountTab(account)}
            >
              <div className="account-icon" style={{ backgroundColor: account.color }}>
                {account.name.charAt(0)}
              </div>
              <h3>{account.name}</h3>
              <div className="account-info">
                <p><strong>Username:</strong> {account.username}</p>
                <p><strong>Password:</strong> {account.password}</p>
              </div>
              {openedWindows.has(account.name) && (
                <div className="status-badge">✓ Tab Open</div>
              )}
            </div>
          ))}
        </div>

        <div className="button-group">
          <button className="btn btn-primary" onClick={openAllAccounts}>
            Open All Accounts
          </button>
          <button className="btn btn-secondary" onClick={closeAllTabs}>
            Close All Tabs
          </button>
          <button className="btn btn-outline" onClick={() => navigate('/login')}>
            Back to Login
          </button>
        </div>

        <div className="info-box">
          <h3>💡 How to Use:</h3>
          <ul>
            <li>Click on any account card to open a new tab with that account</li>
            <li>Click "Open All Accounts" to open all 4 tabs at once</li>
            <li>Each tab will attempt to auto-login (check browser console if it fails)</li>
            <li>Use this to test synchronization between different accounts</li>
            <li>All tabs open in the same browser window for easy switching</li>
          </ul>
        </div>
      </div>
    </div>
  );
};

export default MultiAccountTest;
