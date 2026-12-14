import React from 'react';
import TopBar from '../../components/TopBar';
import CanvasArea from '../../components/CanvasArea';
import { useShapeStudio } from './useShapeStudio';
import ShapeStudioPanel from './ShapeStudioPanel';
import './ShapeStudio.css';

export default function InlineShapeStudio({
  canvasRef,
  canvasSize,
  bgConfig,
  layers,
  watermark,
  gridOn,
  setGridOn,
  magnetOn,
  setMagnetOn,
  zoomMode,
  setZoomMode,
  zoom,
  setZoom,
  pan,
  setPan,
  onClose,
  onAddToCanvas,
  onSaveAndAdd
}) {
  const ratio = (canvasSize?.width || 1080) / (canvasSize?.height || 1080);
  const fallbackW = ratio >= 1 ? 330 : Math.max(140, Math.round(330 * ratio));
  const fallbackH = ratio >= 1 ? Math.max(140, Math.round(330 / ratio)) : 330;

  const studio = useShapeStudio({
    snapOn: magnetOn,
    gridOn,
    zoom,
    pan,
    setZoom,
    setPan,
    boxW: canvasRef.current?.clientWidth || fallbackW,
    boxH: canvasRef.current?.clientHeight || fallbackH,
    onAddToCanvas,
    onSaveAndAdd
  });

  const isZoomed = zoom > 1 || pan.x !== 0 || pan.y !== 0;

  return (
    <>
      <TopBar
        shapeBuilderMode={true}
        onCancelBuilder={onClose}
        onSaveBuilder={() => studio.handleFinish(true)}
        onDoneBuilder={() => studio.handleFinish(false)}
        onDeleteSelected={studio.handleDeleteSelected}
        onUndo={studio.handleUndo}
        canUndo={studio.history.past.length > 0}
        onRedo={studio.handleRedo}
        canRedo={studio.history.future.length > 0}
        zoomMode={zoomMode}
        onToggleZoomMode={() => setZoomMode((z) => !z)}
        isZoomed={isZoomed}
        gridOn={gridOn}
        setGridOn={setGridOn}
        magnetOn={magnetOn}
        setMagnetOn={setMagnetOn}
        layersCount={studio.objects.length}
        onToggleLayers={() => studio.setLayersOpen((v) => !v)}
        hasSelection={studio.selectedIds.length > 0}
        canEdit={false}
      />

      <CanvasArea
        canvasRef={canvasRef}
        canvasSize={canvasSize}
        bgConfig={bgConfig}
        layers={layers}
        selectedId={null}
        setSelectedId={() => {}}
        updateLayer={() => {}}
        watermark={watermark}
        gridOn={gridOn}
        magnetOn={magnetOn}
        drawMode={false}
        zoomMode={zoomMode}
        onExitZoomMode={() => setZoomMode(false)}
        zoom={zoom}
        setZoom={setZoom}
        pan={pan}
        setPan={setPan}
        shapeBuilderStudio={studio}
      />

      <section className="middle-strip" style={{ maxHeight: 215 }}>
        <ShapeStudioPanel studio={studio} />
      </section>
    </>
  );
}
