import React from 'react';
import ThemePanel from './panels/ThemePanel';
import TextPanel from './panels/TextPanel';
import ShapePanel from './panels/ShapePanel';
import BackgroundPanel from './panels/BackgroundPanel';
import ColorPanel from '../color/ColorPanel';

export default function MiddleStrip(props) {
  const { activeTab } = props;

  return (
    <section className="middle-strip">
      {activeTab === 0 && <ThemePanel {...props} />}
      {activeTab === 1 && <TextPanel {...props} />}
      {activeTab === 2 && <ShapePanel {...props} />}
      {activeTab === 3 && <BackgroundPanel {...props} />}
      {activeTab === 4 && <ColorPanel {...props} />}
    </section>
  );
}
