import React, { useState, useEffect, useRef } from 'react';
import { X, Upload, RotateCw, Wand2, Image as ImageIcon, Settings, Eye, Loader2, Trash2, Plus, LayoutGrid, List } from 'lucide-react';
import { Asset, Game } from '../types';

interface AssetEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (asset: Asset) => void;
  onDelete?: (id: string) => void;
  initialAsset?: Asset | null;
  existingIds?: string[];
  availableImages?: string[];
  onImageUploaded?: (path: string) => void;
  games: Game[];
  onCreateGame?: (name: string) => Promise<Game | null>;
  assets?: Asset[];
}

interface ProcessingParams {
  blur_kernel: number;
  canny_low: number;
  canny_high: number;
  dilate_iter: number;
  min_area_ratio: number;
  object_brightness: 'darker' | 'lighter';
  auto_rotate: boolean;
}

type TabType = 'basic' | 'processing';
type AssetType = 'image' | 'dice' | 'deck';

// Helper to convert File or URL to base64
const imageToBase64 = async (source: File | string): Promise<string> => {
  if (typeof source === 'string') {
    // It's a URL, fetch it and convert
    const response = await fetch(source);
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } else {
    // It's a File
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(source);
    });
  }
};

export const AssetEditorModal: React.FC<AssetEditorModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onDelete,
  initialAsset,
  existingIds = [],
  availableImages = [],
  onImageUploaded,
  games,
  onCreateGame,
  assets
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('basic');
  const [assetType, setAssetType] = useState<AssetType>('image');
  const [formData, setFormData] = useState<Partial<Asset>>({
    name: '',
    src: '',
    backSrc: '',
    frontColor: '',
    backColor: '',
    width: 512,
    height: 512,
    anchorX: 0.5,
    anchorY: 0.5,
    tags: [],
    game: '',
    diceSides: [],
    emptyDeckSrc: '',
    cardOffset: { x: 0, y: 0 },
    cards: []
  });
  const [cardSearch, setCardSearch] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [newGame, setNewGame] = useState('');
  const [showNewGameInput, setShowNewGameInput] = useState(false);

  // Image processing state
  const [sourceImage, setSourceImage] = useState<File | null>(null);
  const [sourceImageUrl, setSourceImageUrl] = useState<string>('');
  const [manualRotation, setManualRotation] = useState(0);
  const [processingParams, setProcessingParams] = useState<ProcessingParams>({
    blur_kernel: 5,
    canny_low: 50,
    canny_high: 150,
    dilate_iter: 2,
    min_area_ratio: 0.01,
    object_brightness: 'darker',
    auto_rotate: false
  });
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingError, setProcessingError] = useState<string>('');
  const [convertToWebp, setConvertToWebp] = useState(true);
  const [generateTiers, setGenerateTiers] = useState(false);
  const [skipAutoMask, setSkipAutoMask] = useState(false);
  const [targetField, setTargetField] = useState<'src' | 'backSrc'>('src');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const backFileInputRef = useRef<HTMLInputElement>(null);
  const processingFileInputRef = useRef<HTMLInputElement>(null);
  const lastInitializedAssetId = useRef<string | null>(null);

  // Helper for generic file upload
  const uploadFile = async (file: File): Promise<string | null> => {
    const formDataUpload = new FormData();
    formDataUpload.append('file', file);

    try {
      const response = await fetch('/api/assets/upload', {
        method: 'POST',
        body: formDataUpload,
        credentials: 'include'
      });

      if (response.ok) {
        const result = await response.json();
        return result.url;
      }
    } catch (error) {
      console.error('Upload failed:', error);
    }
    return null;
  };

  useEffect(() => {
    if (!isOpen) {
      lastInitializedAssetId.current = null;
      return;
    }

    const currentAssetId = initialAsset?.id || 'new';

    // If we already initialized for this asset, don't reset
    // This prevents form reset if parent re-renders with new object reference but same asset
    if (lastInitializedAssetId.current === currentAssetId) return;

    lastInitializedAssetId.current = currentAssetId;

    if (initialAsset) {
      setFormData({
        id: initialAsset.id,
        name: initialAsset.name,
        src: initialAsset.src,
        backSrc: initialAsset.backSrc || '',
        frontColor: initialAsset.frontColor || '',
        backColor: initialAsset.backColor || '',
        width: initialAsset.width,
        height: initialAsset.height,
        anchorX: initialAsset.anchorX,
        anchorY: initialAsset.anchorY,
        tags: initialAsset.tags || [],
        game: initialAsset.game || '',
        diceSides: initialAsset.diceSides || [],
        emptyDeckColor: initialAsset.emptyDeckColor || '',
        cardOffset: initialAsset.cardOffset || { x: 0, y: 0 },
        cards: initialAsset.cards || []
      });
      setTagsInput((initialAsset.tags || []).join(', '));

      // Determine asset type
      if (initialAsset.type) {
        setAssetType(initialAsset.type);
      } else if (initialAsset.diceSides && initialAsset.diceSides.length > 0) {
        setAssetType('dice');
      } else if (initialAsset.emptyDeckSrc) {
        setAssetType('deck');
      } else {
        setAssetType('image');
      }
    } else {
      setFormData({
        name: '',
        src: '',
        backSrc: '',
        frontColor: '',
        backColor: '',
        width: 512,
        height: 512,
        anchorX: 0.5,
        anchorY: 0.5,
        tags: [],
        game: '',
        diceSides: [],
        emptyDeckSrc: '',
        emptyDeckColor: '',
        cardOffset: { x: 0, y: 0 },
        cards: []
      });
      setTagsInput('');
      setAssetType('image');
    }
    setActiveTab('basic');
    setSourceImage(null);
    setSourceImageUrl('');
    setPreviewUrl('');
    setManualRotation(0);
    setProcessingError('');
    setIsDragging(false);
    setCardSearch('');
  }, [initialAsset, isOpen]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    if (e.currentTarget.className.includes('deck-card-list')) {
      // Handle drag drop within the card list
      return;
    }

    const file = e.dataTransfer.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;

    if (activeTab === 'basic') {
      await handleFileUpload(file, 'src');
    } else {
      setSourceImage(file);
      setSourceImageUrl(URL.createObjectURL(file));
      setPreviewUrl('');
      setProcessingError('');
    }
  };

  const handleFileUpload = async (file: File, field: 'src' | 'backSrc') => {
    const formDataUpload = new FormData();
    formDataUpload.append('file', file);

    try {
      const response = await fetch('/api/assets/upload', {
        method: 'POST',
        body: formDataUpload,
        credentials: 'include'
      });

      if (response.ok) {
        const result = await response.json();
        setFormData(prev => ({ ...prev, [field]: result.url }));

        // Get image dimensions
        const img = new window.Image();
        img.onload = () => {
          if (field === 'src') {
            setFormData(prev => ({ ...prev, width: img.width, height: img.height }));
          }
        };
        img.src = result.url;
      }
    } catch (error) {
      console.error('Upload failed:', error);
    }
  };

  const handleProcessingFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSourceImage(file);
      setSourceImageUrl(URL.createObjectURL(file));
      setPreviewUrl('');
      setProcessingError('');
    }
  };

  const handleProcessImage = async () => {
    const imageSource = sourceImage || sourceImageUrl || (activeTab === 'processing' && formData.src ? formData.src : null);

    if (!imageSource) {
      setProcessingError('Please select an image first');
      return;
    }

    setIsProcessing(true);
    setProcessingError('');

    try {
      // Convert image to base64
      const imageBase64 = await imageToBase64(imageSource);

      let processedBase64: string;
      let resultWidth: number;
      let resultHeight: number;

      if (skipAutoMask) {
        // Skip auto-masking, just convert/rotate
        if (manualRotation !== 0) {
          // Use rotate endpoint
          const response = await fetch('/api/process/rotate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              image: imageBase64,
              rotation: manualRotation
            }),
            credentials: 'include'
          });

          if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error || 'Rotation failed');
          }

          const result = await response.json();
          processedBase64 = result.result;
          resultWidth = result.width;
          resultHeight = result.height;
        } else {
          // No rotation, just use the original image (convert format if needed)
          processedBase64 = imageBase64;
          const img = new window.Image();
          await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = imageBase64;
          });
          resultWidth = img.width;
          resultHeight = img.height;
        }
      } else {
        // Use auto-masking
        const response = await fetch('/api/process/automask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image: imageBase64,
            rotation: manualRotation,
            blurKernel: processingParams.blur_kernel,
            cannyLow: processingParams.canny_low,
            cannyHigh: processingParams.canny_high,
            dilateIter: processingParams.dilate_iter,
            minAreaRatio: processingParams.min_area_ratio,
            objectBrightness: processingParams.object_brightness,
            autoRotate: processingParams.auto_rotate
          }),
          credentials: 'include'
        });

        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || 'Processing failed');
        }

        const result = await response.json();
        processedBase64 = result.processed;
        resultWidth = result.width;
        resultHeight = result.height;
      }

      // Preview the processed image
      setPreviewUrl(processedBase64);

      // Upload the processed image to get a permanent URL
      const processedBlob = await fetch(processedBase64).then(r => r.blob());
      const formDataUpload = new FormData();
      formDataUpload.append('file', processedBlob, convertToWebp ? 'processed.webp' : 'processed.png');

      const uploadResponse = await fetch('/api/assets/upload', {
        method: 'POST',
        body: formDataUpload,
        credentials: 'include'
      });

      if (uploadResponse.ok) {
        const uploadResult = await uploadResponse.json();
        setFormData(prev => ({
          ...prev,
          [targetField]: uploadResult.url,
          width: targetField === 'src' ? resultWidth : prev.width,
          height: targetField === 'src' ? resultHeight : prev.height
        }));

        // Generate tiers if enabled
        if (generateTiers) {
          await handleGenerateTiers(uploadResult.url);
        }
      } else {
        throw new Error('Failed to save processed image');
      }
    } catch (error) {
      setProcessingError(error instanceof Error ? error.message : 'Processing failed');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRotateOnly = async () => {
    const imageSource = sourceImage || sourceImageUrl || (activeTab === 'processing' && formData.src ? formData.src : null);

    if (!imageSource) {
      setProcessingError('Please select an image first');
      return;
    }

    setIsProcessing(true);
    setProcessingError('');

    try {
      // Convert image to base64
      const imageBase64 = await imageToBase64(imageSource);

      const response = await fetch('/api/process/rotate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: imageBase64,
          rotation: manualRotation
        }),
        credentials: 'include'
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Rotation failed');
      }

      const result = await response.json();
      const rotatedBase64 = result.result;
      setPreviewUrl(rotatedBase64);

      // Upload the rotated image
      const rotatedBlob = await fetch(rotatedBase64).then(r => r.blob());
      const formDataUpload = new FormData();
      formDataUpload.append('file', rotatedBlob, convertToWebp ? 'rotated.webp' : 'rotated.png');

      const uploadResponse = await fetch('/api/assets/upload', {
        method: 'POST',
        body: formDataUpload,
        credentials: 'include'
      });

      if (uploadResponse.ok) {
        const uploadResult = await uploadResponse.json();
        setFormData(prev => ({
          ...prev,
          [targetField]: uploadResult.url,
          width: targetField === 'src' ? result.width : prev.width,
          height: targetField === 'src' ? result.height : prev.height
        }));
      } else {
        throw new Error('Failed to save rotated image');
      }
    } catch (error) {
      setProcessingError(error instanceof Error ? error.message : 'Rotation failed');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGenerateTiers = async (imageUrl: string) => {
    try {
      // Fetch the image and convert to base64
      const imageBase64 = await imageToBase64(imageUrl);

      const response = await fetch('/api/process/generate-tiers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: imageBase64 }),
        credentials: 'include'
      });

      if (!response.ok) {
        console.error('Tier generation failed');
        return;
      }

      // Upload the generated tiers and capture URLs
      const tiers = await response.json();
      const tierUrls: { [key: string]: string } = {};

      for (const [tierName, tierData] of Object.entries(tiers)) {
        if (tierName === 'original' || (tierData as any).skipped) continue;

        const tierBlob = await fetch((tierData as any).image).then(r => r.blob());
        const tierFormData = new FormData();
        tierFormData.append('file', tierBlob, `${tierName}.webp`);

        const uploadResponse = await fetch('/api/assets/upload', {
          method: 'POST',
          body: tierFormData,
          credentials: 'include'
        });

        if (uploadResponse.ok) {
          const result = await uploadResponse.json();
          tierUrls[tierName] = result.url;
        }
      }

      // Update formData with tier URLs
      setFormData(prev => {
        if (targetField === 'src') {
          return {
            ...prev,
            srcMedium: tierUrls.medium || prev.srcMedium,
            srcLow: tierUrls.low || prev.srcLow,
            thumbnailSrc: tierUrls.thumbnail || prev.thumbnailSrc
          };
        } else {
          return {
            ...prev,
            backSrcMedium: tierUrls.medium || prev.backSrcMedium,
            backSrcLow: tierUrls.low || prev.backSrcLow
          };
        }
      });
    } catch (error) {
      console.error('Tier generation error:', error);
    }
  };

  const handleAddSide = () => {
    setFormData(prev => ({
      ...prev,
      diceSides: [...(prev.diceSides || []), { src: '', label: '' }]
    }));
  };

  const handleRemoveSide = (index: number) => {
    setFormData(prev => ({
      ...prev,
      diceSides: (prev.diceSides || []).filter((_, i) => i !== index)
    }));
  };

  const handleUpdateSide = (index: number, field: 'src' | 'label', value: string) => {
    setFormData(prev => ({
      ...prev,
      diceSides: (prev.diceSides || []).map((side, i) =>
        i === index ? { ...side, [field]: value } : side
      )
    }));
  };

  const handleSideFileUpload = async (file: File, index: number) => {
    const url = await uploadFile(file);
    if (url) {
      handleUpdateSide(index, 'src', url);
    }
  };

  const handleSave = async () => {
    const tags = tagsInput.split(',').map(t => t.trim()).filter(Boolean);
    let gameValue = formData.game;

    // Validate ID uniqueness
    const newId = formData.id || `asset-${Date.now()}`;
    if (existingIds && existingIds.includes(newId)) {
      // If we are editing, it's okay if the ID matches the initial ID
      if (!initialAsset || initialAsset.id !== newId) {
        alert(`Asset ID "${newId}" already exists. Please choose a unique ID.`);
        return;
      }
    }

    // Create new game if needed
    if (showNewGameInput && newGame && onCreateGame) {
      const createdGame = await onCreateGame(newGame);
      if (createdGame) {
        gameValue = createdGame.name;
      }
    } else if (showNewGameInput && newGame) {
      gameValue = newGame;
    }

    const assetToSave: Asset = {
      id: newId,
      name: formData.name || 'Untitled',
      src: formData.src || '',
      backSrc: formData.backSrc || undefined,
      frontColor: formData.frontColor || undefined,
      backColor: formData.backColor || undefined,
      width: formData.width || 512,
      height: formData.height || 512,
      anchorX: formData.anchorX ?? 0.5,
      anchorY: formData.anchorY ?? 0.5,
      tags,
      game: gameValue || undefined,
      emptyDeckSrc: assetType === 'deck' ? formData.emptyDeckSrc : undefined,
      emptyDeckColor: assetType === 'deck' ? formData.emptyDeckColor : undefined,
      cardOffset: assetType === 'deck' ? formData.cardOffset : undefined,
      cards: assetType === 'deck' ? formData.cards : undefined,
      type: assetType
    };

    onSave(assetToSave);
    onClose();
  };

  if (!isOpen) return null;

  const hasMainImage = !!formData.src;

  return (
    <div className="modal-overlay" onClick={(e) => {
      // Only close if clicking the overlay itself, not children
      if (e.target === e.currentTarget) onClose();
    }}>
      <div
        className={`modal-content asset-editor-modal ${isDragging ? 'dragging' : ''}`}
        onClick={e => e.stopPropagation()}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragging && (
          <div className="drag-overlay">
            <div className="drag-message">
              <Upload size={48} />
              <p>Drop image to {activeTab === 'basic' ? 'upload' : 'process'}</p>
            </div>
          </div>
        )}
        <div className="modal-header">
          <h2>{initialAsset ? 'Edit Asset' : 'Create Asset'}</h2>
          <button className="icon-button" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        {/* Tabs */}
        <div className="modal-tabs">
          <button
            className={`modal-tab ${activeTab === 'basic' ? 'active' : ''}`}
            onClick={() => setActiveTab('basic')}
          >
            <Settings size={16} />
            Basic Info
          </button>
          <button
            className={`modal-tab ${activeTab === 'processing' ? 'active' : ''}`}
            onClick={() => setActiveTab('processing')}
          >
            <Wand2 size={16} />
            Image Processing
          </button>
        </div>

        <div className="modal-body">
          {/* Basic Info Tab */}
          {activeTab === 'basic' && (
            <div className="asset-editor-form">
              <div className="form-group">
                <label>Asset Type</label>
                <div className="type-selector">
                  <button
                    className={`type-button ${assetType === 'image' ? 'active' : ''}`}
                    onClick={() => setAssetType('image')}
                  >
                    <ImageIcon size={16} /> Image/Token
                  </button>
                  <button
                    className={`type-button ${assetType === 'dice' ? 'active' : ''}`}
                    onClick={() => setAssetType('dice')}
                  >
                    <RotateCw size={16} /> Dice
                  </button>
                  <button
                    className={`type-button ${assetType === 'deck' ? 'active' : ''}`}
                    onClick={() => setAssetType('deck')}
                  >
                    <Settings size={16} /> Deck
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label>ID</label>
                <input
                  type="text"
                  value={formData.id || ''}
                  onChange={e => setFormData(prev => ({ ...prev, id: e.target.value }))}
                  placeholder="Asset ID (unique)"
                />
              </div>

              <div className="form-group">
                <label>Name</label>
                <input
                  type="text"
                  value={formData.name || ''}
                  onChange={e => setFormData(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="Asset name"
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>Front Image URL</label>
                  <div className="url-input-group">
                    <input
                      type="text"
                      value={formData.src || ''}
                      onChange={e => setFormData(prev => ({ ...prev, src: e.target.value }))}
                      placeholder="/assets/image.png"
                    />
                    <button
                      className="icon-button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Upload image"
                    >
                      <Upload size={16} />
                    </button>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={e => e.target.files?.[0] && handleFileUpload(e.target.files[0], 'src')}
                  />
                </div>

                <div className="form-group">
                  <label>Back Image URL (optional)</label>
                  <div className="url-input-group">
                    <input
                      type="text"
                      value={formData.backSrc || ''}
                      onChange={e => setFormData(prev => ({ ...prev, backSrc: e.target.value }))}
                      placeholder="/assets/image-back.png"
                    />
                    <button
                      className="icon-button"
                      onClick={() => backFileInputRef.current?.click()}
                      title="Upload image"
                    >
                      <Upload size={16} />
                    </button>
                  </div>
                  <input
                    ref={backFileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={e => e.target.files?.[0] && handleFileUpload(e.target.files[0], 'backSrc')}
                  />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>Front Color (optional, used if no image)</label>
                  <div className="color-input-group">
                    <input
                      type="color"
                      value={(formData.frontColor || '#808080').slice(0, 7)}
                      onChange={e => {
                        const opacity = formData.frontColor?.length === 9 ? formData.frontColor.slice(7) : 'ff';
                        setFormData(prev => ({ ...prev, frontColor: e.target.value + opacity }));
                      }}
                      style={{ width: '40px', height: '32px', padding: '2px', cursor: 'pointer' }}
                    />
                    <input
                      type="text"
                      value={formData.frontColor || ''}
                      onChange={e => setFormData(prev => ({ ...prev, frontColor: e.target.value }))}
                      placeholder="#808080ff (with alpha)"
                      style={{ flex: 1 }}
                    />
                    <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                      <span>α</span>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={formData.frontColor?.length === 9 ? Math.round(parseInt(formData.frontColor.slice(7), 16) / 255 * 100) : 100}
                        onChange={e => {
                          const hex = (formData.frontColor || '#808080').slice(0, 7);
                          const alpha = Math.round(parseInt(e.target.value) * 255 / 100).toString(16).padStart(2, '0');
                          setFormData(prev => ({ ...prev, frontColor: hex + alpha }));
                        }}
                        style={{ width: '60px' }}
                      />
                      <span style={{ width: '30px', textAlign: 'right' }}>
                        {formData.frontColor?.length === 9 ? Math.round(parseInt(formData.frontColor.slice(7), 16) / 255 * 100) : 100}%
                      </span>
                    </label>
                    {formData.frontColor && (
                      <button
                        className="icon-button"
                        onClick={() => setFormData(prev => ({ ...prev, frontColor: '' }))}
                        title="Clear color"
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="form-group">
                  <label>Back Color (optional)</label>
                  <div className="color-input-group">
                    <input
                      type="color"
                      value={(formData.backColor || '#808080').slice(0, 7)}
                      onChange={e => {
                        const opacity = formData.backColor?.length === 9 ? formData.backColor.slice(7) : 'ff';
                        setFormData(prev => ({ ...prev, backColor: e.target.value + opacity }));
                      }}
                      style={{ width: '40px', height: '32px', padding: '2px', cursor: 'pointer' }}
                    />
                    <input
                      type="text"
                      value={formData.backColor || ''}
                      onChange={e => setFormData(prev => ({ ...prev, backColor: e.target.value }))}
                      placeholder="#808080ff (with alpha)"
                      style={{ flex: 1 }}
                    />
                    <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                      <span>α</span>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={formData.backColor?.length === 9 ? Math.round(parseInt(formData.backColor.slice(7), 16) / 255 * 100) : 100}
                        onChange={e => {
                          const hex = (formData.backColor || '#808080').slice(0, 7);
                          const alpha = Math.round(parseInt(e.target.value) * 255 / 100).toString(16).padStart(2, '0');
                          setFormData(prev => ({ ...prev, backColor: hex + alpha }));
                        }}
                        style={{ width: '60px' }}
                      />
                      <span style={{ width: '30px', textAlign: 'right' }}>
                        {formData.backColor?.length === 9 ? Math.round(parseInt(formData.backColor.slice(7), 16) / 255 * 100) : 100}%
                      </span>
                    </label>
                    {formData.backColor && (
                      <button
                        className="icon-button"
                        onClick={() => setFormData(prev => ({ ...prev, backColor: '' }))}
                        title="Clear color"
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {assetType === 'dice' && (
                <div className="form-group">
                  <label>Dice Sides</label>
                  <div className="dice-sides-list">
                    {(formData.diceSides || []).map((side, index) => (
                      <div key={index} className="dice-side-row">
                        <div className="side-image-preview">
                          {side.src ? (
                            <img src={side.src} alt={`Side ${index + 1}`} />
                          ) : (
                            <div className="placeholder"><ImageIcon size={16} /></div>
                          )}
                          <label className="upload-trigger">
                            <Upload size={12} />
                            <input
                              type="file"
                              accept="image/*"
                              style={{ display: 'none' }}
                              onChange={e => e.target.files?.[0] && handleSideFileUpload(e.target.files[0], index)}
                            />
                          </label>
                        </div>
                        <input
                          type="text"
                          value={side.label || ''}
                          onChange={e => handleUpdateSide(index, 'label', e.target.value)}
                          placeholder="Label (e.g. 1, 6, Crit)"
                        />
                        <button className="icon-button danger" onClick={() => handleRemoveSide(index)}>
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                    <button className="add-side-button" onClick={handleAddSide}>
                      <Plus size={16} /> Add Side
                    </button>
                  </div>
                </div>
              )}


              {assetType === 'deck' && (
                <>
                  <div className="form-group">
                    <div className="label-row-with-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <label>Deck Contents (Pre-built)</label>
                      <div className="view-toggle" style={{ display: 'flex', gap: '4px' }}>
                        <button
                          className={`icon-button ${viewMode === 'list' ? 'active' : ''}`}
                          onClick={() => setViewMode('list')}
                          title="List View"
                          style={{ padding: '4px' }}
                        >
                          <List size={16} />
                        </button>
                        <button
                          className={`icon-button ${viewMode === 'grid' ? 'active' : ''}`}
                          onClick={() => setViewMode('grid')}
                          title="Grid View"
                          style={{ padding: '4px' }}
                        >
                          <LayoutGrid size={16} />
                        </button>
                      </div>
                    </div>
                    <div className="deck-contents-editor">
                      <div className="card-search">
                        <input
                          type="text"
                          value={cardSearch}
                          onChange={e => setCardSearch(e.target.value)}
                          placeholder="Search for cards to add..."
                          className="search-input"
                        />
                        {cardSearch && (
                          <div className="search-results">
                            {(assets || [])
                              .filter(a =>
                                (a.type !== 'deck') && // Don't allow adding decks to decks
                                ((a.game || '') === (formData.game || '')) && // Only allow assets from same game/category
                                (a.name.toLowerCase().includes(cardSearch.toLowerCase()) ||
                                  a.tags?.some(t => t.toLowerCase().includes(cardSearch.toLowerCase())))
                              )
                              .slice(0, 5)
                              .map(asset => (
                                <div
                                  key={asset.id}
                                  className="search-result-item"
                                  onClick={() => {
                                    setFormData(prev => ({
                                      ...prev,
                                      cards: [...(prev.cards || []), asset.id]
                                    }));
                                    setCardSearch('');
                                  }}
                                >
                                  <img src={asset.thumbnailSrc || asset.src || ''} alt="" />
                                  <span>{asset.name}</span>
                                  <Plus size={14} />
                                </div>
                              ))
                            }
                          </div>
                        )}
                      </div>

                      <div className="deck-card-list">
                        <p className="hint">
                          {formData.cards?.length
                            ? `${formData.cards.length} cards in deck`
                            : "No cards added. This will be an empty deck container."}
                        </p>
                        <div
                          className={`card-grid ${viewMode === 'list' ? 'list-view' : 'grid-view'}`}
                          style={viewMode === 'grid' ? { display: 'grid' } : { display: 'flex' }}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();

                            // Check for internal reorder
                            const dragIndexStr = e.dataTransfer.getData('text/plain');

                            // Check for asset drop
                            let droppedAssetId: string | null = null;
                            try {
                              const assetData = e.dataTransfer.getData('application/x-lite-vtt-asset');
                              if (assetData) {
                                const parsed = JSON.parse(assetData);
                                droppedAssetId = parsed.assetId;
                              }
                            } catch (err) { }

                            if (!droppedAssetId && dragIndexStr) {
                              const dragIndex = parseInt(dragIndexStr);
                              if (!isNaN(dragIndex)) {
                                // It's a reorder, but dropped on container (append to end?)
                                // For simplicity, let's just allow drops on items for reorder, 
                                // or if dropped on container, append to end.
                                setFormData(prev => {
                                  const cards = [...(prev.cards || [])];
                                  const item = cards[dragIndex];
                                  cards.splice(dragIndex, 1);
                                  cards.push(item);
                                  return { ...prev, cards };
                                });
                                return;
                              }
                            }

                            if (droppedAssetId) {
                              // Add dropped asset
                              setFormData(prev => ({
                                ...prev,
                                cards: [...(prev.cards || []), droppedAssetId!]
                              }));
                            }
                          }}
                        >
                          {(formData.cards || []).map((cardId, index) => {
                            const cardAsset = (assets || []).find(a => a.id === cardId);
                            return (
                              <div
                                key={`${cardId}-${index}`}
                                className="deck-card-item"
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.setData('text/plain', index.toString());
                                  // Also set asset data to allow dragging OUT to gameboard
                                  e.dataTransfer.setData('application/x-lite-vtt-asset', JSON.stringify({
                                    assetId: cardId,
                                    kind: 'card'
                                  }));

                                  // Set custom drag image if possible
                                  const target = e.currentTarget as HTMLElement;
                                  const img = target.querySelector('img');
                                  if (img) {
                                    e.dataTransfer.setDragImage(img, 16, 16);
                                  }
                                }}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const dragIndexStr = e.dataTransfer.getData('text/plain');
                                  const dragIndex = parseInt(dragIndexStr);

                                  if (!isNaN(dragIndex)) {
                                    // Reorder
                                    setFormData(prev => {
                                      const cards = [...(prev.cards || [])];
                                      const item = cards[dragIndex];
                                      cards.splice(dragIndex, 1);
                                      cards.splice(index, 0, item);
                                      return { ...prev, cards };
                                    });
                                  } else {
                                    // Check for asset drop (insert here)
                                    try {
                                      const assetData = e.dataTransfer.getData('application/x-lite-vtt-asset');
                                      if (assetData) {
                                        const parsed = JSON.parse(assetData);
                                        if (parsed.assetId) {
                                          setFormData(prev => {
                                            const cards = [...(prev.cards || [])];
                                            cards.splice(index, 0, parsed.assetId);
                                            return { ...prev, cards };
                                          });
                                        }
                                      }
                                    } catch (err) { }
                                  }
                                }}
                              >
                                {cardAsset ? (
                                  <>
                                    <img src={cardAsset.thumbnailSrc || cardAsset.src} alt={cardAsset.name} />
                                    <span title={cardAsset.name}>{cardAsset.name}</span>
                                  </>
                                ) : (
                                  <span className="error">Unknown Asset ({cardId})</span>
                                )}
                                <button
                                  className="remove-btn"
                                  onClick={() => {
                                    setFormData(prev => ({
                                      ...prev,
                                      cards: (prev.cards || []).filter((_, i) => i !== index)
                                    }));
                                  }}
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="form-group">
                    <label>Empty Deck Appearance</label>
                    <div className="url-input-group">
                      <input
                        type="text"
                        value={formData.emptyDeckSrc || ''}
                        onChange={e => setFormData(prev => ({ ...prev, emptyDeckSrc: e.target.value }))}
                        placeholder="/assets/deck-empty.png"
                      />
                      <label className="icon-button">
                        <Upload size={16} />
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={async e => {
                            if (e.target.files?.[0]) {
                              const url = await uploadFile(e.target.files[0]);
                              if (url) setFormData(prev => ({ ...prev, emptyDeckSrc: url }));
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="form-group">
                    <label>Empty Deck Color (optional, used if no image)</label>
                    <div className="color-input-group">
                      <input
                        type="color"
                        value={(formData.emptyDeckColor || '#808080').slice(0, 7)}
                        onChange={e => {
                          const opacity = formData.emptyDeckColor?.length === 9 ? formData.emptyDeckColor.slice(7) : 'ff';
                          setFormData(prev => ({ ...prev, emptyDeckColor: e.target.value + opacity }));
                        }}
                        style={{ width: '40px', height: '32px', padding: '2px', cursor: 'pointer' }}
                      />
                      <input
                        type="text"
                        value={formData.emptyDeckColor || ''}
                        onChange={e => setFormData(prev => ({ ...prev, emptyDeckColor: e.target.value }))}
                        placeholder="#808080ff (with alpha)"
                        style={{ flex: 1 }}
                      />
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                        <span>α</span>
                        <input
                          type="range"
                          min="0"
                          max="100"
                          value={formData.emptyDeckColor?.length === 9 ? Math.round(parseInt(formData.emptyDeckColor.slice(7), 16) / 255 * 100) : 100}
                          onChange={e => {
                            const hex = (formData.emptyDeckColor || '#808080').slice(0, 7);
                            const alpha = Math.round(parseInt(e.target.value) * 255 / 100).toString(16).padStart(2, '0');
                            setFormData(prev => ({ ...prev, emptyDeckColor: hex + alpha }));
                          }}
                          style={{ width: '60px' }}
                        />
                        <span style={{ width: '30px', textAlign: 'right' }}>
                          {formData.emptyDeckColor?.length === 9 ? Math.round(parseInt(formData.emptyDeckColor.slice(7), 16) / 255 * 100) : 100}%
                        </span>
                      </label>
                      {formData.emptyDeckColor && (
                        <button
                          className="icon-button"
                          onClick={() => setFormData(prev => ({ ...prev, emptyDeckColor: '' }))}
                          title="Clear color"
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label>Card Offset X</label>
                      <input
                        type="number"
                        value={formData.cardOffset?.x || 0}
                        onChange={e => setFormData(prev => ({
                          ...prev,
                          cardOffset: { ...prev.cardOffset, x: parseFloat(e.target.value) || 0 } as any
                        }))}
                      />
                    </div>
                    <div className="form-group">
                      <label>Card Offset Y</label>
                      <input
                        type="number"
                        value={formData.cardOffset?.y || 0}
                        onChange={e => setFormData(prev => ({
                          ...prev,
                          cardOffset: { ...prev.cardOffset, y: parseFloat(e.target.value) || 0 } as any
                        }))}
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="form-row">
                <div className="form-group">
                  <label>Width</label>
                  <input
                    type="number"
                    value={formData.width}
                    onChange={e => setFormData(prev => ({ ...prev, width: parseInt(e.target.value) || 512 }))}
                  />
                </div>
                <div className="form-group">
                  <label>Height</label>
                  <input
                    type="number"
                    value={formData.height}
                    onChange={e => setFormData(prev => ({ ...prev, height: parseInt(e.target.value) || 512 }))}
                  />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>Anchor X (0-1)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="1"
                    value={formData.anchorX}
                    onChange={e => setFormData(prev => ({ ...prev, anchorX: parseFloat(e.target.value) || 0.5 }))}
                  />
                </div>
                <div className="form-group">
                  <label>Anchor Y (0-1)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="1"
                    value={formData.anchorY}
                    onChange={e => setFormData(prev => ({ ...prev, anchorY: parseFloat(e.target.value) || 0.5 }))}
                  />
                </div>
              </div>

              <div className="form-group">
                <label>Tags (comma-separated)</label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={e => setTagsInput(e.target.value)}
                  placeholder="tag1, tag2, tag3"
                />
              </div>

              <div className="form-group">
                <label>Game / Category</label>
                {!showNewGameInput ? (
                  <div className="game-select-row">
                    <select
                      value={formData.game}
                      onChange={e => setFormData(prev => ({ ...prev, game: e.target.value }))}
                    >
                      <option value="">No category</option>
                      {games.map(game => (
                        <option key={game.id} value={game.name}>{game.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setShowNewGameInput(true)}
                    >
                      + New
                    </button>
                  </div>
                ) : (
                  <div className="game-select-row">
                    <input
                      type="text"
                      value={newGame}
                      onChange={e => setNewGame(e.target.value)}
                      placeholder="New category name"
                    />
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setShowNewGameInput(false)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              {formData.src && (
                <div className="form-group">
                  <label>Preview</label>
                  <div className="asset-preview">
                    <img src={formData.src} alt="Preview" />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Image Processing Tab */}
          {activeTab === 'processing' && (
            <div className="image-processing-form">
              <div className="processing-info">
                <p>Process images to create transparent assets with auto-masking, rotation, and format conversion.</p>
              </div>

              {/* Source Image Selection */}
              <div className="form-group">
                <label>Source Image</label>
                <div className="source-image-options">
                  <button
                    className="upload-button"
                    onClick={() => processingFileInputRef.current?.click()}
                  >
                    <Upload size={16} />
                    Upload Image
                  </button>
                  <input
                    ref={processingFileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handleProcessingFileSelect}
                  />
                  <span className="or-divider">or</span>
                  <input
                    type="text"
                    value={sourceImageUrl}
                    onChange={e => {
                      setSourceImageUrl(e.target.value);
                      setSourceImage(null);
                    }}
                    placeholder="Enter image URL"
                    className="url-input"
                  />
                </div>
                {!sourceImage && !sourceImageUrl && formData.src && (
                  <div className="use-current-image">
                    <button
                      className="text-button"
                      onClick={() => setSourceImageUrl(formData.src || '')}
                    >
                      Use current asset image
                    </button>
                  </div>
                )}
              </div>

              {/* Source Preview */}
              {(sourceImage || sourceImageUrl) && (
                <div className="form-group">
                  <label>Source Preview</label>
                  <div className="source-preview">
                    <img
                      src={sourceImage ? URL.createObjectURL(sourceImage) : sourceImageUrl}
                      alt="Source"
                      style={{ transform: `rotate(${manualRotation}deg)` }}
                    />
                  </div>
                </div>
              )}

              {/* Manual Rotation */}
              <div className="form-group">
                <label>Manual Rotation: {manualRotation}°</label>
                <input
                  type="range"
                  min="-180"
                  max="180"
                  value={manualRotation}
                  onChange={e => setManualRotation(parseInt(e.target.value))}
                  className="rotation-slider"
                />
                <div className="rotation-actions">
                  <button
                    className="icon-button"
                    onClick={() => setManualRotation(0)}
                    title="Reset rotation"
                  >
                    Reset
                  </button>
                  <button
                    className="action-button secondary"
                    onClick={handleRotateOnly}
                    disabled={isProcessing || (!sourceImage && !sourceImageUrl && !formData.src)}
                  >
                    <RotateCw size={16} />
                    Apply Rotation Only
                  </button>
                </div>
              </div>

              {/* Processing Parameters */}
              <div className="processing-params">
                <div className="section-header-toggle">
                  <h4>Auto-Masking Parameters</h4>
                  <label className="toggle-switch" title={skipAutoMask ? "Enable Auto-Masking" : "Disable Auto-Masking"}>
                    <input
                      type="checkbox"
                      checked={!skipAutoMask}
                      onChange={e => setSkipAutoMask(!e.target.checked)}
                    />
                    <span className="toggle-slider"></span>
                  </label>
                </div>

                <div className={`processing-params-content ${skipAutoMask ? 'disabled' : ''}`}>

                  <div className="form-row">
                    <div className="form-group">
                      <label>Blur Kernel</label>
                      <input
                        type="number"
                        min="1"
                        step="2"
                        value={processingParams.blur_kernel}
                        onChange={e => setProcessingParams(prev => ({
                          ...prev,
                          blur_kernel: parseInt(e.target.value) || 5
                        }))}
                      />
                    </div>
                    <div className="form-group">
                      <label>Dilate Iterations</label>
                      <input
                        type="number"
                        min="0"
                        value={processingParams.dilate_iter}
                        onChange={e => setProcessingParams(prev => ({
                          ...prev,
                          dilate_iter: parseInt(e.target.value) || 2
                        }))}
                      />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label>Canny Low</label>
                      <input
                        type="number"
                        min="0"
                        max="255"
                        value={processingParams.canny_low}
                        onChange={e => setProcessingParams(prev => ({
                          ...prev,
                          canny_low: parseInt(e.target.value) || 50
                        }))}
                      />
                    </div>
                    <div className="form-group">
                      <label>Canny High</label>
                      <input
                        type="number"
                        min="0"
                        max="255"
                        value={processingParams.canny_high}
                        onChange={e => setProcessingParams(prev => ({
                          ...prev,
                          canny_high: parseInt(e.target.value) || 150
                        }))}
                      />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label>Min Area Ratio</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="1"
                        value={processingParams.min_area_ratio}
                        onChange={e => setProcessingParams(prev => ({
                          ...prev,
                          min_area_ratio: parseFloat(e.target.value) || 0.01
                        }))}
                      />
                    </div>
                    <div className="form-group">
                      <label>Object Brightness</label>
                      <select
                        value={processingParams.object_brightness}
                        onChange={e => setProcessingParams(prev => ({
                          ...prev,
                          object_brightness: e.target.value as 'darker' | 'lighter'
                        }))}
                      >
                        <option value="darker">Darker</option>
                        <option value="lighter">Lighter</option>
                      </select>
                    </div>
                  </div>

                  <div className="form-group checkbox-group">
                    <label>
                      <input
                        type="checkbox"
                        checked={processingParams.auto_rotate}
                        onChange={e => setProcessingParams(prev => ({
                          ...prev,
                          auto_rotate: e.target.checked
                        }))}
                      />
                      Auto-rotate to align long edge horizontally
                    </label>
                  </div>
                </div>
              </div>

              {/* Output Options */}
              <div className="output-options">
                <h4>Output Options</h4>
                <div className="form-group">
                  <label>Target Field</label>
                  <div className="radio-group">
                    <label>
                      <input
                        type="radio"
                        name="targetField"
                        checked={targetField === 'src'}
                        onChange={() => setTargetField('src')}
                      />
                      Front Image
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="targetField"
                        checked={targetField === 'backSrc'}
                        onChange={() => setTargetField('backSrc')}
                      />
                      Back Image
                    </label>
                  </div>
                </div>
                <div className="output-options-row">
                  <div className="form-group checkbox-group">
                    <label>
                      <input
                        type="checkbox"
                        checked={convertToWebp}
                        onChange={e => setConvertToWebp(e.target.checked)}
                      />
                      Convert to WebP format
                    </label>
                  </div>
                  <div className="form-group checkbox-group">
                    <label>
                      <input
                        type="checkbox"
                        checked={generateTiers}
                        onChange={e => setGenerateTiers(e.target.checked)}
                      />
                      Generate asset tiers (medium: 1024px, low: 300px)
                    </label>
                  </div>
                </div>
              </div>

              {/* Process Button */}
              <div className="process-actions">
                <button
                  className="action-button primary"
                  onClick={handleProcessImage}
                  disabled={isProcessing || (!sourceImage && !sourceImageUrl)}
                >
                  {isProcessing ? (
                    <>
                      <Loader2 size={16} className="spinning" />
                      Processing...
                    </>
                  ) : (
                    <>
                      <Wand2 size={16} />
                      Process Image
                    </>
                  )}
                </button>
              </div>

              {/* Error Display */}
              {processingError && (
                <div className="processing-error">
                  {processingError}
                </div>
              )}

              {/* Processed Preview */}
              {previewUrl && (
                <div className="form-group">
                  <label>Processed Result</label>
                  <div className="processed-preview">
                    <img src={previewUrl} alt="Processed" />
                  </div>
                  <div className="use-as-image-actions">
                    <button
                      className="action-button primary"
                      onClick={async () => {
                        // Upload the preview image and set as front image
                        try {
                          const blob = await fetch(previewUrl).then(r => r.blob());
                          const formDataUpload = new FormData();
                          formDataUpload.append('file', blob, convertToWebp ? 'front.webp' : 'front.png');

                          const uploadResponse = await fetch('/api/assets/upload', {
                            method: 'POST',
                            body: formDataUpload,
                            credentials: 'include'
                          });

                          if (uploadResponse.ok) {
                            const uploadResult = await uploadResponse.json();
                            setFormData(prev => ({
                              ...prev,
                              src: uploadResult.url
                            }));
                            if (onImageUploaded) onImageUploaded(uploadResult.url);
                          }
                        } catch (error) {
                          console.error('Failed to set as front image:', error);
                        }
                      }}
                    >
                      <ImageIcon size={16} />
                      Use as Front Image
                    </button>
                    <button
                      className="action-button secondary"
                      onClick={async () => {
                        // Upload the preview image and set as back image
                        try {
                          const blob = await fetch(previewUrl).then(r => r.blob());
                          const formDataUpload = new FormData();
                          formDataUpload.append('file', blob, convertToWebp ? 'back.webp' : 'back.png');

                          const uploadResponse = await fetch('/api/assets/upload', {
                            method: 'POST',
                            body: formDataUpload,
                            credentials: 'include'
                          });

                          if (uploadResponse.ok) {
                            const uploadResult = await uploadResponse.json();
                            setFormData(prev => ({
                              ...prev,
                              backSrc: uploadResult.url
                            }));
                            if (onImageUploaded) onImageUploaded(uploadResult.url);
                          }
                        } catch (error) {
                          console.error('Failed to set as back image:', error);
                        }
                      }}
                    >
                      <ImageIcon size={16} />
                      Use as Back Image
                    </button>
                  </div>
                  <p className="preview-note">
                    Click a button above to use this processed image as the front or back of your asset.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          {initialAsset && onDelete && (
            <button
              className="action-button danger"
              onClick={() => {
                if (confirm('Are you sure you want to delete this asset?')) {
                  onDelete(initialAsset.id);
                  onClose();
                }
              }}
            >
              <Trash2 size={16} />
              Delete
            </button>
          )}
          <div className="footer-spacer" />
          <button className="action-button secondary" onClick={onClose}>
            Cancel
          </button>
          {(() => {
            // Determine if save should be disabled and why
            const reasons: string[] = [];
            if (!formData.name) reasons.push('Name is required');
            if (!formData.src && !formData.frontColor) reasons.push('Front Image URL or Front Color is required');
            if (assetType === 'deck' && !formData.emptyDeckSrc && !formData.frontColor) reasons.push('Deck requires Empty Deck Image or Front Color');
            const isDisabled = reasons.length > 0;

            return (
              <button
                className="action-button primary"
                onClick={handleSave}
                disabled={isDisabled}
                title={isDisabled ? reasons.join('; ') : undefined}
              >
                {initialAsset ? 'Save Changes' : 'Create Asset'}
              </button>
            );
          })()}
        </div>
      </div>
    </div>
  );
};

export default AssetEditorModal;