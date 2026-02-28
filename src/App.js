import { useState } from 'react';
import Auth from './components/Auth';
import Chat from './components/Chat';
import YouTubeDownload from './components/YouTubeDownload';
import './App.css';

function App() {
  const [user, setUser] = useState(() => {
    const stored = localStorage.getItem('chatapp_user');
    if (!stored) return null;
    try { return JSON.parse(stored); } catch { return { username: stored }; }
  });
  const [activeTab, setActiveTab] = useState('chat');

  const handleLogin = (userData) => {
    localStorage.setItem('chatapp_user', JSON.stringify(userData));
    setUser(userData);
  };

  const handleLogout = () => {
    localStorage.removeItem('chatapp_user');
    setUser(null);
  };

  if (!user) {
    return <Auth onLogin={handleLogin} />;
  }

  return (
    <div className="app-shell">
      {/* Top tab bar */}
      <nav className="app-tabs">
        <button
          className={`app-tab ${activeTab === 'chat' ? 'app-tab-active' : ''}`}
          onClick={() => setActiveTab('chat')}
        >
          💬 Chat
        </button>
        <button
          className={`app-tab ${activeTab === 'youtube' ? 'app-tab-active' : ''}`}
          onClick={() => setActiveTab('youtube')}
        >
          ▶ YouTube Channel Download
        </button>
        <div className="app-tab-spacer" />
        <span className="app-tab-user">{[user.firstName, user.lastName].filter(Boolean).join(' ') || user.username}</span>
        <button className="app-tab-logout" onClick={handleLogout}>Log out</button>
      </nav>

      {/* Tab content */}
      <div className="app-tab-content">
        {activeTab === 'chat' && (
          <Chat
            username={user.username}
            firstName={user.firstName || ''}
            lastName={user.lastName || ''}
            onLogout={handleLogout}
          />
        )}
        {activeTab === 'youtube' && <YouTubeDownload />}
      </div>
    </div>
  );
}

export default App;
