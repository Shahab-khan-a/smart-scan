// CropScreen — automatically detects document corners so surrounding table /
// background is removed via perspective warp, lets the user drag any of the
// 4 corners to adjust, rotate 90° / flip horizontally via expo-image-manipulator,
// or choose fixed crop presets (4:3, A4, Square, Full image).
// "Continue to Clean" auto-applies active document corners and navigates to
// Enhance with the clean straightened { uri, width, height }.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  PanResponder,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type LayoutRectangle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImageManipulator from 'expo-image-manipulator';

import { useTheme } from '../theme';
import { useSettings } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';
import SecondaryButton from '../components/SecondaryButton';
import PresetChip from '../components/PresetChip';
import { clamp } from '../services/enhance';
import {
  orderQuadCorners,
  quadToArray,
  type DocumentQuad,
  type Point2D,
} from '../services/documentScan';
import { detectDocumentFromUri, warpDocumentFromUri } from '../services/imageIo';
import { toAppError } from '../services/errors';
import { showAlert } from '../utils/alert';
import { formatDimensions } from '../utils/format';
import type { CropScreenProps } from '../navigation/types';

type CropPresetId = 'document' | 'original' | '4:3' | 'a4' | 'square';
type CornerKey = 'topLeft' | 'topRight' | 'bottomRight' | 'bottomLeft';

const CORNER_KEYS: CornerKey[] = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];

const PRESETS: { id: CropPresetId; label: string; ratio: number | null }[] = [
  { id: 'document', label: 'Document', ratio: null },
  { id: 'original', label: 'Original', ratio: null },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: 'a4', label: 'A4', ratio: 1 / 1.414 },
  { id: 'square', label: 'Square', ratio: 1 },
];

interface ImageState {
  uri: string;
  width: number;
  height: number;
}

function defaultInsetQuad(width: number, height: number): DocumentQuad {
  const mx = Math.round(width * 0.08);
  const my = Math.round(height * 0.08);
  return {
    topLeft: { x: mx, y: my },
    topRight: { x: Math.max(mx + 1, width - 1 - mx), y: my },
    bottomRight: { x: Math.max(mx + 1, width - 1 - mx), y: Math.max(my + 1, height - 1 - my) },
    bottomLeft: { x: mx, y: Math.max(my + 1, height - 1 - my) },
  };
}

/** Centred crop rect for the given aspect ratio (width / height). */
function centredCropRect(
  width: number,
  height: number,
  ratio: number,
): { originX: number; originY: number; width: number; height: number } {
  const imageRatio = width / height;
  if (imageRatio > ratio) {
    const cropWidth = Math.round(height * ratio);
    return {
      originX: Math.round((width - cropWidth) / 2),
      originY: 0,
      width: cropWidth,
      height,
    };
  }
  const cropHeight = Math.round(width / ratio);
  return {
    originX: 0,
    originY: Math.round((height - cropHeight) / 2),
    width,
    height: cropHeight,
  };
}

export default function CropScreen({ route, navigation }: CropScreenProps): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const { settings: appSettings } = useSettings();
  const originalRef = useRef<ImageState>(route.params);
  const [current, setCurrent] = useState<ImageState>(route.params);
  const [preset, setPreset] = useState<CropPresetId>('original');
  const [docQuad, setDocQuad] = useState<DocumentQuad | null>(null);
  const [showQuad, setShowQuad] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [documentCropped, setDocumentCropped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [frameLayout, setFrameLayout] = useState<LayoutRectangle | null>(null);

  const detectRequestRef = useRef(0);
  const docQuadRef = useRef<DocumentQuad | null>(null);
  docQuadRef.current = docQuad;
  const currentRef = useRef<ImageState>(current);
  currentRef.current = current;
  const frameLayoutRef = useRef<LayoutRectangle | null>(null);
  frameLayoutRef.current = frameLayout;

  const activeDragRef = useRef<{
    corner: CornerKey;
    startImgPt: Point2D;
  } | null>(null);

  const runAutoDetect = async (target: ImageState, autoSelect: boolean) => {
    const reqId = ++detectRequestRef.current;
    setDetecting(true);
    try {
      const detected = await detectDocumentFromUri(target.uri, target.width, target.height);
      if (reqId !== detectRequestRef.current) return;
      if (detected) {
        setDocQuad(detected.quad);
        if (autoSelect) {
          setShowQuad(true);
          setPreset('document');
        }
      } else {
        setDocQuad(null);
        if (autoSelect) {
          setShowQuad(false);
          setPreset('original');
        }
      }
    } finally {
      if (reqId === detectRequestRef.current) {
        setDetecting(false);
      }
    }
  };

  useEffect(() => {
    void runAutoDetect(route.params, true);
    return () => {
      detectRequestRef.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cornerPanResponders = useMemo(() => {
    const map = {} as Record<CornerKey, ReturnType<typeof PanResponder.create>>;
    for (const key of CORNER_KEYS) {
      map[key] = PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          const q = docQuadRef.current;
          if (!q) return;
          activeDragRef.current = {
            corner: key,
            startImgPt: { ...q[key] },
          };
        },
        onPanResponderMove: (_evt, gesture) => {
          const drag = activeDragRef.current;
          const layout = frameLayoutRef.current;
          const cur = currentRef.current;
          const q = docQuadRef.current;
          if (!drag || drag.corner !== key || !layout || layout.width <= 0 || layout.height <= 0 || !q) {
            return;
          }
          const scaleX = cur.width / layout.width;
          const scaleY = cur.height / layout.height;
          const nx = clamp(Math.round(drag.startImgPt.x + gesture.dx * scaleX), 0, cur.width - 1);
          const ny = clamp(Math.round(drag.startImgPt.y + gesture.dy * scaleY), 0, cur.height - 1);
          setDocQuad((prev) => (prev ? { ...prev, [key]: { x: nx, y: ny } } : prev));
        },
        onPanResponderRelease: () => {
          activeDragRef.current = null;
        },
        onPanResponderTerminate: () => {
          activeDragRef.current = null;
        },
      });
    }
    return map;
  }, []);

  const runManipulation = async (
    label: string,
    actions: ImageManipulator.Action[],
    reDetect = false,
  ): Promise<void> => {
    setBusy(true);
    setBusyLabel(label);
    try {
      const result = await ImageManipulator.manipulateAsync(current.uri, actions, {
        compress: 1,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      const next: ImageState = { uri: result.uri, width: result.width, height: result.height };
      setCurrent(next);
      setShowQuad(false);
      setDocQuad(null);
      if (reDetect && !documentCropped) {
        void runAutoDetect(next, true);
      }
    } catch (e: any) {
      showAlert('Could not edit image', toAppError(e, 'unknown').message);
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const applyDocumentWarp = async (navigateAfter: boolean) => {
    if (!docQuad) {
      if (navigateAfter) {
        navigation.navigate('Enhance', current);
      }
      return;
    }
    setBusy(true);
    setBusyLabel('Removing background & straightening…');
    try {
      const ordered = orderQuadCorners([
        docQuad.topLeft,
        docQuad.topRight,
        docQuad.bottomRight,
        docQuad.bottomLeft,
      ]);
      const warped = await warpDocumentFromUri(
        current.uri,
        ordered,
        current.width,
        current.height,
        appSettings.maxOutputDimension,
      );
      setCurrent(warped);
      setShowQuad(false);
      setDocQuad(null);
      setDocumentCropped(true);
      setPreset('original');
      if (navigateAfter) {
        navigation.navigate('Enhance', {
          ...warped,
          isDocument: true,
          sourceUri: originalRef.current.uri,
        });
      }
    } catch (e: any) {
      showAlert('Could not crop document', toAppError(e, 'unknown').message);
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const rotate = () => runManipulation('Rotating…', [{ rotate: 90 }], true);
  const flip = () =>
    runManipulation('Flipping…', [{ flip: ImageManipulator.FlipType.Horizontal }], true);

  const applyPreset = async (id: CropPresetId) => {
    setPreset(id);
    if (id === 'document') {
      if (docQuad) {
        setShowQuad(true);
      } else {
        setDocQuad(defaultInsetQuad(current.width, current.height));
        setShowQuad(true);
        void runAutoDetect(current, true);
      }
      return;
    }
    setShowQuad(false);
    if (id === 'original') {
      return;
    }
    const def = PRESETS.find((p) => p.id === id);
    if (!def || def.ratio == null) return;
    const rect = centredCropRect(current.width, current.height, def.ratio);
    await runManipulation('Cropping…', [{ crop: rect }]);
  };

  const useFullImage = () => {
    setCurrent(originalRef.current);
    setDocumentCropped(false);
    setShowQuad(false);
    setDocQuad(null);
    setPreset('original');
  };

  const isModified =
    current.uri !== originalRef.current.uri ||
    current.width !== originalRef.current.width ||
    current.height !== originalRef.current.height;

  const viewQuadPoints = useMemo(() => {
    if (!showQuad || !docQuad || !frameLayout || frameLayout.width <= 0 || frameLayout.height <= 0) {
      return null;
    }
    const ordered = quadToArray(
      orderQuadCorners([
        docQuad.topLeft,
        docQuad.topRight,
        docQuad.bottomRight,
        docQuad.bottomLeft,
      ]),
    );
    const sx = frameLayout.width / current.width;
    const sy = frameLayout.height / current.height;
    return ordered.map((p) => ({ x: p.x * sx, y: p.y * sy }));
  }, [showQuad, docQuad, frameLayout, current.width, current.height]);

  const rawViewCorners = useMemo(() => {
    if (!showQuad || !docQuad || !frameLayout || frameLayout.width <= 0 || frameLayout.height <= 0) {
      return null;
    }
    const sx = frameLayout.width / current.width;
    const sy = frameLayout.height / current.height;
    return {
      topLeft: { x: docQuad.topLeft.x * sx, y: docQuad.topLeft.y * sy },
      topRight: { x: docQuad.topRight.x * sx, y: docQuad.topRight.y * sy },
      bottomRight: { x: docQuad.bottomRight.x * sx, y: docQuad.bottomRight.y * sy },
      bottomLeft: { x: docQuad.bottomLeft.x * sx, y: docQuad.bottomLeft.y * sy },
    };
  }, [showQuad, docQuad, frameLayout, current.width, current.height]);

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={{
        padding: spacing?.md ?? 16,
        maxWidth: 640,
        width: '100%',
        alignSelf: 'center',
      }}>
      <View
        style={[styles.frame, { backgroundColor: colors.surfaceVariant, borderRadius: 16 }]}
        onLayout={(e) => setFrameLayout(e.nativeEvent.layout)}>
        <Image
          source={{ uri: current.uri }}
          style={{ width: '100%', aspectRatio: current.width / current.height }}
          resizeMode="contain"
          accessibilityLabel="Image to crop"
        />

        {showQuad && viewQuadPoints && rawViewCorners ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
            {viewQuadPoints.map((a, idx) => {
              const b = viewQuadPoints[(idx + 1) % 4];
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const length = Math.hypot(dx, dy);
              const angle = Math.atan2(dy, dx);
              const midX = (a.x + b.x) * 0.5;
              const midY = (a.y + b.y) * 0.5;
              return (
                <View
                  key={`edge-${idx}`}
                  pointerEvents="none"
                  style={[
                    styles.edgeLine,
                    {
                      backgroundColor: colors.primary,
                      width: length,
                      left: midX - length * 0.5,
                      top: midY - 1.5,
                      transform: [{ rotate: `${angle}rad` }],
                    },
                  ]}
                />
              );
            })}
            {CORNER_KEYS.map((key) => {
              const pt = rawViewCorners[key];
              return (
                <View
                  key={key}
                  {...cornerPanResponders[key].panHandlers}
                  accessibilityLabel={`Drag ${key} corner`}
                  style={[
                    styles.handleHit,
                    {
                      left: pt.x - 18,
                      top: pt.y - 18,
                    },
                  ]}>
                  <View
                    style={[
                      styles.handleDot,
                      {
                        borderColor: colors.primary,
                        backgroundColor: '#FFFFFF',
                      },
                    ]}
                  />
                </View>
              );
            })}
          </View>
        ) : null}
      </View>

      <Text style={[typography.caption, { color: colors.textSecondary, marginTop: spacing.sm, textAlign: 'center' }]}>
        {formatDimensions(current.width, current.height)}
        {detecting
          ? ' · Detecting document…'
          : showQuad
            ? ' · Document detected (drag corners to adjust)'
            : documentCropped
              ? ' · Document cropped & straightened'
              : ''}
        {busy ? ` · ${busyLabel}` : ''}
      </Text>

      {busy ? (
        <View style={[styles.busy, { marginTop: spacing.md }]}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[typography.bodySmall, { color: colors.textSecondary, marginLeft: spacing.sm }]}>
            {busyLabel}
          </Text>
        </View>
      ) : null}

      <Text style={[styles.section, { color: colors.text, marginTop: spacing.lg }]}>Crop shape</Text>
      <View style={styles.chips}>
        {PRESETS.map((p) => (
          <PresetChip
            key={p.id}
            label={p.label}
            selected={preset === p.id}
            disabled={busy}
            onPress={() => applyPreset(p.id)}
          />
        ))}
      </View>

      {showQuad && docQuad ? (
        <View style={{ marginTop: spacing.md }}>
          <SecondaryButton
            title="Crop & Remove Background"
            icon="scan"
            disabled={busy}
            onPress={() => applyDocumentWarp(false)}
          />
        </View>
      ) : null}

      <Text style={[styles.section, { color: colors.text }]}>Adjust</Text>
      <View style={styles.adjustRow}>
        <TouchableOpacity
          onPress={rotate}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Rotate 90 degrees"
          style={[styles.adjustBtn, { backgroundColor: colors.surface, opacity: busy ? 0.5 : 1 }]}>
          <Ionicons name="refresh-outline" size={22} color={colors.secondary} />
          <Text style={[typography.label, { color: colors.text, marginTop: 4 }]}>Rotate 90°</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={flip}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Flip horizontally"
          style={[styles.adjustBtn, { backgroundColor: colors.surface, opacity: busy ? 0.5 : 1 }]}>
          <Ionicons name="swap-horizontal-outline" size={22} color={colors.secondary} />
          <Text style={[typography.label, { color: colors.text, marginTop: 4 }]}>Flip</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={useFullImage}
          disabled={busy || (!isModified && !showQuad)}
          accessibilityRole="button"
          accessibilityLabel="Use full image"
          style={[
            styles.adjustBtn,
            { backgroundColor: colors.surface, opacity: busy || (!isModified && !showQuad) ? 0.5 : 1 },
          ]}>
          <Ionicons name="expand-outline" size={22} color={colors.secondary} />
          <Text style={[typography.label, { color: colors.text, marginTop: 4 }]}>Full image</Text>
        </TouchableOpacity>
      </View>

      <View style={{ marginTop: spacing.xl }}>
        <PrimaryButton
          title={showQuad ? 'Crop Document & Clean' : 'Continue to Clean'}
          icon="arrow-forward"
          disabled={busy}
          onPress={() => {
            if (showQuad && docQuad) {
              void applyDocumentWarp(true);
            } else {
              navigation.navigate('Enhance', {
                uri: current.uri,
                width: current.width,
                height: current.height,
                isDocument: documentCropped,
                sourceUri: originalRef.current.uri,
              });
            }
          }}
        />
        <View style={{ height: spacing.sm }} />
        <SecondaryButton title="Back to Scan" onPress={() => navigation.goBack()} disabled={busy} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  adjustBtn: {
    alignItems: 'center',
    borderRadius: 12,
    flex: 1,
    paddingVertical: 14,
  },
  adjustRow: { flexDirection: 'row', gap: 10 },
  busy: { alignItems: 'center', flexDirection: 'row', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  edgeLine: {
    height: 3,
    position: 'absolute',
  },
  frame: { overflow: 'hidden', position: 'relative' },
  handleDot: {
    borderRadius: 11,
    borderWidth: 3,
    elevation: 4,
    height: 22,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.35,
    shadowRadius: 2,
    width: 22,
  },
  handleHit: {
    alignItems: 'center',
    height: 36,
    justifyContent: 'center',
    position: 'absolute',
    width: 36,
  },
  root: { flex: 1 },
  section: { fontSize: 15, fontWeight: '700', marginBottom: 10, marginTop: 18 },
});
