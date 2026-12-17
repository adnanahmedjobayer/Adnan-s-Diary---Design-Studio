import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Plus, Download, Quote, Undo2, Redo2, Grid3X3,
  Layers, Edit3, Trash2, Magnet, MoreVertical,
  Type, Sticker, Shapes, Brush, ImagePlus,
  FileArchive, Image as ImageIcon, Maximize2, FolderOpen,
  CheckCircle2, Stamp, ZoomIn, Upload, X, Check, Bell, RefreshCw
} from 'lucide-react';

const TopBar = memo(function TopBar({
  shapeBuilderMode = false,
  onCancelBuilder,
  onSaveBuilder,
  onDoneBuilder,
  onAddText,
  onAddSticker,
  onOpenShapes,
  onStartDrawing,
  onAddGalleryPhoto,
  onOpenQuotes,
  unreadNotifCount = 0,
  hasUpdateAlert = false,
  onOpenNotifications,
  onManualOfflineSync,
  onExportAdp,
  onSaveImage,
  onSaveDraft,
  onOpenDrafts,
  onFullscreenPreview,
  onOpenAdp,
  onBackupData,
  onRestoreData,
  backupBusy,
  autoSaveEnabled,
  onToggleAutoSave,
  watermarkEnabled,
  canInstallApp,
  onInstallApp,
  onOpenWatermark,
  onEditSelected,
  onDeleteSelected,
  onUndo,
  canUndo,
  onRedo,
  canRedo,
  zoomMode,
  onToggleZoomMode,
  isZoomed,
  gridOn,
  setGridOn,
  magnetOn,
  setMagnetOn,
  layersCount,
  onToggleLayers,
  hasSelection,
  canEdit
}) {
  const [openMenu, setOpenMenu] = useState(null);
  const actionsRef = useRef(null);

  const editEnabled = canEdit !== undefined ? canEdit : hasSelection;

  useEffect(() => {
    const closeOnOutside = (e) => {
      if (actionsRef.current && !actionsRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('pointerdown', closeOnOutside);
    return () => document.removeEventListener('pointerdown', closeOnOutside);
  }, []);

  const toggleMenu = (name) => {
    setOpenMenu((prev) => (prev === name ? null : name));
  };

  const runAction = (fn) => {
    setOpenMenu(null);
    fn?.();
  };

  return (
    <header className="topbar-wrapper">
      {shapeBuilderMode ? (
        <div className="topbar-row-1">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={onCancelBuilder} title="Close Builder">
              <X size={15} />
            </button>
            <div className="brand-title">Shape Studio</div>
          </div>
          <div className="top-actions">
            <button
              className="badge-btn"
              onClick={onSaveBuilder}
              style={{ border: '1px solid rgba(56,189,248,0.45)', color: '#7dd3fc', padding: '0 10px' }}
            >
              Save
            </button>
            <button
              className="badge-btn active"
              onClick={onDoneBuilder}
              style={{ background: '#0284c7', padding: '0 10px' }}
            >
              <Check size={12} /> Done
            </button>
          </div>
        </div>
      ) : (
        <div className="topbar-row-1">
          <div className="brand-title">Aᴅɴꫝɴ's Dɪᴀʀʏ</div>

          <div className="top-actions" ref={actionsRef}>
            <div className="topbar-dropdown-wrap">
              <button
                className={`icon-btn ${openMenu === 'add' ? 'active' : ''}`}
                title="Add"
                onClick={() => toggleMenu('add')}
              >
                <Plus size={17} />
              </button>

              {openMenu === 'add' && (
                <div className="topbar-dropdown-menu">
                  <button className="dropdown-item" onClick={() => runAction(onAddText)}>
                    <Type size={15} /> <span>Text</span>
                  </button>
                  <button className="dropdown-item" onClick={() => runAction(onAddSticker)}>
                    <Sticker size={15} /> <span>Sticker</span>
                  </button>
                  <button className="dropdown-item" onClick={() => runAction(onOpenShapes)}>
                    <Shapes size={15} /> <span>Shape</span>
                  </button>
                  <button className="dropdown-item" onClick={() => runAction(onStartDrawing)}>
                    <Brush size={15} /> <span>Draw</span>
                  </button>
                  <button className="dropdown-item" onClick={() => runAction(onAddGalleryPhoto)}>
                    <ImagePlus size={15} /> <span>From Gallery</span>
                  </button>
                </div>
              )}
            </div>

            <button
              className="icon-btn"
              title="Quotes"
              onClick={() => {
                setOpenMenu(null);
                onOpenQuotes();
              }}
            >
              <Quote size={16} />
            </button>

            <button
              className={`icon-btn ${hasUpdateAlert ? 'active' : ''}`}
              title="Updates & Notices"
              style={{ position: 'relative' }}
              onClick={() => {
                setOpenMenu(null);
                onOpenNotifications?.();
              }}
            >
              <Bell size={16} />
              {(unreadNotifCount > 0 || hasUpdateAlert) && (
                <span className="notif-badge-dot">
                  {unreadNotifCount > 9 ? '9+' : unreadNotifCount > 0 ? unreadNotifCount : '!'}
                </span>
              )}
            </button>

            <div className="topbar-dropdown-wrap">
              <button
                className={`icon-btn ${openMenu === 'save' ? 'active' : ''}`}
                title="Save"
                onClick={() => toggleMenu('save')}
              >
                <Download size={16} />
              </button>

              {openMenu === 'save' && (
                <div className="topbar-dropdown-menu">
                  <button className="dropdown-item" onClick={() => runAction(onSaveDraft)}>
                    <FolderOpen size={15} color="#38bdf8" /> <span>Save as Draft</span>
                  </button>
                  <button className="dropdown-item" onClick={() => runAction(onExportAdp)}>
                    <FileArchive size={15} /> <span>Save as .adp</span>
                  </button>
                  <button className="dropdown-item" onClick={() => runAction(onSaveImage)}>
                    <ImageIcon size={15} /> <span>Save as Image</span>
                  </button>
                </div>
              )}
            </div>

            <div className="topbar-dropdown-wrap">
              <button
                className={`icon-btn ${openMenu === 'more' ? 'active' : ''}`}
                title="More"
                onClick={() => toggleMenu('more')}
              >
                <MoreVertical size={16} />
              </button>

              {openMenu === 'more' && (
                <div className="topbar-dropdown-menu">
                  <button className="dropdown-item" onClick={() => runAction(onFullscreenPreview)}>
                    <Maximize2 size={15} /> <span>Fullscreen View</span>
                  </button>
                  <button className="dropdown-item" onClick={() => runAction(onOpenDrafts)}>
                    <FolderOpen size={15} color="#38bdf8" /> <span>My Drafts</span>
                  </button>
                  <button className="dropdown-item" onClick={() => runAction(onOpenAdp)}>
                    <FolderOpen size={15} /> <span>Open .adp</span>
                  </button>
                  {canInstallApp && (
                    <button className="dropdown-item" onClick={() => runAction(onInstallApp)}>
                      <Download size={15} color="#38bdf8" /> <span>Install App</span>
                    </button>
                  )}
                  <button className="dropdown-item" onClick={() => runAction(onOpenWatermark)}>
                    <Stamp size={15} color={watermarkEnabled ? '#38bdf8' : '#94a3b8'} />
                    <span>Watermark: {watermarkEnabled ? 'On' : 'Off'}</span>
                  </button>
                  <button className="dropdown-item" onClick={() => runAction(onToggleAutoSave)}>
                    <CheckCircle2 size={15} color={autoSaveEnabled ? '#38bdf8' : '#64748b'} />
                    <span>Auto Save: {autoSaveEnabled ? 'On' : 'Off'}</span>
                  </button>
                  <button className="dropdown-item" onClick={() => runAction(onManualOfflineSync)}>
                    <RefreshCw size={15} color="#38bdf8" />
                    <span>Sync Offline Cache</span>
                  </button>
                  <button className="dropdown-item" disabled={backupBusy} onClick={() => runAction(onBackupData)}>
                    <FileArchive size={15} color="#38bdf8" />
                    <span>{backupBusy ? 'Working...' : 'Backup Data (.zip)'}</span>
                  </button>
                  <button className="dropdown-item" disabled={backupBusy} onClick={() => runAction(onRestoreData)}>
                    <Upload size={15} color="#86efac" />
                    <span>Restore Backup</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="topbar-row-2">
        <div className="edit-pill">
          {!shapeBuilderMode && (
            <button
              className="btn-edit"
              onClick={onEditSelected}
              disabled={!editEnabled}
              style={{ opacity: editEnabled ? 1 : 0.45 }}
            >
              <Edit3 size={12} /> Edit
            </button>
          )}
          <button
            className="btn-del"
            onClick={onDeleteSelected}
            disabled={!hasSelection}
            style={{ opacity: hasSelection ? 1 : 0.45 }}
          >
            <Trash2 size={13} />
          </button>
        </div>

        <div className="tool-pills">
          <button
            className="icon-btn"
            style={{ width: 26, height: 26, opacity: canUndo ? 1 : 0.4 }}
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo"
          >
            <Undo2 size={13} />
          </button>

          <button
            className="icon-btn"
            style={{ width: 26, height: 26, opacity: canRedo ? 1 : 0.4 }}
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo"
          >
            <Redo2 size={13} />
          </button>

          <button
            className={`icon-btn ${zoomMode || isZoomed ? 'active' : ''}`}
            style={{ width: 26, height: 26 }}
            onClick={onToggleZoomMode}
            title="Zoom Mode"
          >
            <ZoomIn size={13} />
          </button>

          <button
            className={`badge-btn ${magnetOn ? 'active' : ''}`}
            onClick={() => setMagnetOn(!magnetOn)}
            title="Magnet Snap"
          >
            <Magnet size={12} />
          </button>

          <button
            className={`badge-btn ${gridOn ? 'active' : ''}`}
            onClick={() => setGridOn(!gridOn)}
            title="Grid"
          >
            <Grid3X3 size={12} />
          </button>

          <button className="badge-btn" onClick={onToggleLayers}>
            <Layers size={12} /> {layersCount}
          </button>
        </div>
      </div>
    </header>
  );
});

export default TopBar;
