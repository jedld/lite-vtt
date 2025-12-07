import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface Props {
    missingAssets: string[];
    onDismiss: () => void;
}

const MissingAssetsPanel: React.FC<Props> = ({ missingAssets, onDismiss }) => {
    if (missingAssets.length === 0) return null;

    return (
        <div className="missing-assets-panel">
            <div className="header">
                <div className="title">
                    <AlertTriangle size={20} color="#f59e0b" />
                    <span>Missing Assets Detected</span>
                </div>
                <button className="icon-only" onClick={onDismiss} title="Dismiss">
                    <X size={16} />
                </button>
            </div>
            <div className="content">
                <p>The following assets referenced in this board are missing from the library:</p>
                <ul>
                    {missingAssets.map((src, index) => (
                        <li key={index} title={src}>{src.split('/').pop()}</li>
                    ))}
                </ul>
            </div>
            <style>{`
        .missing-assets-panel {
          position: absolute;
          bottom: 20px;
          right: 20px;
          width: 300px;
          background: var(--bg-color);
          border: 1px solid var(--border-color);
          border-radius: 8px;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
          z-index: 1000;
          overflow: hidden;
          animation: slideIn 0.3s ease-out;
        }
        .missing-assets-panel .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 12px;
          background: rgba(245, 158, 11, 0.1);
          border-bottom: 1px solid var(--border-color);
        }
        .missing-assets-panel .title {
          display: flex;
          align-items: center;
          gap: 8px;
          font-weight: 600;
          color: #f59e0b;
        }
        .missing-assets-panel .content {
          padding: 12px;
          max-height: 200px;
          overflow-y: auto;
        }
        .missing-assets-panel p {
          margin: 0 0 8px 0;
          font-size: 0.9em;
          color: var(--text-color-secondary);
        }
        .missing-assets-panel ul {
          margin: 0;
          padding-left: 20px;
          font-size: 0.9em;
        }
        .missing-assets-panel li {
          margin-bottom: 4px;
          word-break: break-all;
        }
        @keyframes slideIn {
          from { transform: translateY(20px); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
      `}</style>
        </div>
    );
};

export default MissingAssetsPanel;
