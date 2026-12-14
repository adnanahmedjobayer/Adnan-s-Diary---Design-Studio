import React, { Suspense, lazy, memo } from 'react';
import ThemePanel from './panels/ThemePanel';

const TextPanel = lazy(() => import('./panels/TextPanel'));
const ShapePanel = lazy(() => import('../shapes/ShapePanel'));
const BackgroundPanel = lazy(() => import('./panels/BackgroundPanel'));

const PanelFallback = () => (
  <div style={{ padding: '16px 8px', textAlign: 'center', fontSize: 11, color: '#64748b' }}>
    Loading...
  </div>
);

const MiddleStrip = memo(function MiddleStrip(props) {
  const { activeTab } = props;

  return (
    <section className="middle-strip">
      {activeTab === 0 && <ThemePanel {...props} />}
      {activeTab !== 0 && (
        <Suspense fallback={<PanelFallback />}>
          {activeTab === 1 && <TextPanel {...props} />}
          {activeTab === 2 && <ShapePanel {...props} />}
          {activeTab === 3 && <BackgroundPanel {...props} />}
        </Suspense>
      )}
    </section>
  );
});

export default MiddleStrip;
