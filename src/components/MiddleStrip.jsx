import React, { memo } from 'react';
import ThemePanel from './panels/ThemePanel';
import TextPanel from './panels/TextPanel';
import ShapePanel from './panels/ShapePanel';
import BackgroundPanel from './panels/BackgroundPanel';

const MiddleStrip = memo(function MiddleStrip(props) {
  const { activeTab } = props;

  return (
    <section className="middle-strip">
      {activeTab === 0 && <ThemePanel {...props} />}
      {activeTab === 1 && <TextPanel {...props} />}
      {activeTab === 2 && <ShapePanel {...props} />}
      {activeTab === 3 && <BackgroundPanel {...props} />}
    </section>
  );
});

export default MiddleStrip;
