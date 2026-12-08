import React, { memo } from 'react';
import { Sparkles, Type, Shapes, Image as ImageIcon, Globe } from 'lucide-react';

const BottomNav = memo(function BottomNav({ activeTab, setActiveTab }) {
  const navItems = [
    { id: 0, label: 'Themes', icon: <Sparkles size={18} /> },
    { id: 1, label: 'Text', icon: <Type size={18} /> },
    { id: 2, label: 'Shapes', icon: <Shapes size={18} /> },
    { id: 3, label: 'Background', icon: <ImageIcon size={18} /> },
    { id: 4, label: 'Community', icon: <Globe size={18} /> }
  ];

  return (
    <nav className="bottom-nav">
      {navItems.map((item) => (
        <button
          key={item.id}
          className={`nav-btn ${activeTab === item.id ? 'active' : ''}`}
          onClick={() => setActiveTab(item.id)}
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
});

export default BottomNav;
