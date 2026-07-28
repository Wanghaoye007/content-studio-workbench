import { describe, expect, it } from 'vitest';
import {
  buildFocusNodeIds,
  buildViewportPadding,
  choosePanelPlacement,
  constrainNodePositionToViewport,
  flowNodeRectToViewport,
  getCanvasFitPadding,
  getViewportPanToAvoidObstacles,
  hasViewportClipping,
  hasViewportObstruction,
  isUsableCanvasSize,
  isUserViewportGesture,
  placeNodePicker,
  shouldApplyAutoFocus,
  shouldApplyResponsiveFit,
} from '../src/client/workbench/viewportDirector';

describe('viewport director', () => {
  const viewport = { left: 240, right: 1440, top: 48, bottom: 900 };
  const panel = { width: 320, height: 540 };

  it('places the panel on the side with enough room', () => {
    expect(choosePanelPlacement(
      { left: 1040, right: 1280, top: 200, bottom: 520 },
      viewport,
      panel,
      16,
    )).toBe('left');

    expect(choosePanelPlacement(
      { left: 320, right: 560, top: 200, bottom: 520 },
      viewport,
      panel,
      16,
    )).toBe('right');
  });

  it('prefers the right side when both sides fit', () => {
    expect(choosePanelPlacement(
      { left: 760, right: 1000, top: 200, bottom: 520 },
      { left: 0, right: 1920, top: 0, bottom: 1080 },
      panel,
      16,
    )).toBe('right');
  });

  it('uses the larger side when the panel cannot fully fit', () => {
    expect(choosePanelPlacement(
      { left: 430, right: 670, top: 200, bottom: 520 },
      { left: 240, right: 900, top: 48, bottom: 760 },
      panel,
      16,
    )).toBe('right');
  });

  it('keeps a node picker at the release point when the center has room', () => {
    expect(placeNodePicker(
      { x: 800, y: 400 },
      viewport,
      { width: 320, height: 420 },
      16,
    )).toEqual({
      position: { x: 560, y: 352 },
      panelPlacement: 'right',
    });
  });

  it('clamps a node picker inside all four viewport edges', () => {
    const picker = { width: 320, height: 420 };

    expect(placeNodePicker({ x: 245, y: 300 }, viewport, picker, 16))
      .toMatchObject({ position: { x: 16, y: 252 }, panelPlacement: 'right' });
    expect(placeNodePicker({ x: 1420, y: 300 }, viewport, picker, 16))
      .toMatchObject({ position: { x: 864, y: 252 }, panelPlacement: 'left' });
    expect(placeNodePicker({ x: 720, y: 49 }, viewport, picker, 16))
      .toMatchObject({ position: { x: 480, y: 16 } });
    expect(placeNodePicker({ x: 720, y: 895 }, viewport, picker, 16))
      .toMatchObject({ position: { x: 480, y: 416 } });
  });

  it('moves a dragged node back inside the viewport safety margin at the current zoom', () => {
    expect(constrainNodePositionToViewport(
      { x: 1200, y: 760 },
      { left: 1390, right: 1510, top: 820, bottom: 940 },
      viewport,
      0.5,
      24,
    )).toEqual({ x: 1012, y: 632 });

    expect(constrainNodePositionToViewport(
      { x: -80, y: -60 },
      { left: 180, right: 300, top: 12, bottom: 132 },
      viewport,
      2,
      24,
    )).toEqual({ x: -38, y: -30 });
  });

  it('projects the final React Flow position into browser viewport coordinates', () => {
    expect(flowNodeRectToViewport(
      { x: 1200, y: 760 },
      { width: 320, height: 360 },
      { x: 60, y: 266, zoom: 0.25 },
      { x: 288, y: 64 },
    )).toEqual({
      left: 648,
      right: 728,
      top: 520,
      bottom: 610,
    });
  });

  it('nudges a dragged node away from floating canvas controls by the shortest path', () => {
    expect(constrainNodePositionToViewport(
      { x: 100, y: 100 },
      { left: 50, right: 250, top: 50, bottom: 250 },
      { left: 0, right: 1000, top: 0, bottom: 800 },
      0.5,
      24,
      [{ left: 24, right: 100, top: 24, bottom: 500 }],
    )).toEqual({ x: 248, y: 100 });
  });

  it('detects clipping against the same safety margin used after resize', () => {
    expect(hasViewportClipping([
      { left: 300, right: 520, top: 120, bottom: 360 },
      { left: 1180, right: 1408, top: 400, bottom: 680 },
    ], viewport, 24)).toBe(false);

    expect(hasViewportClipping([
      { left: 300, right: 520, top: 120, bottom: 360 },
      { left: 1220, right: 1428, top: 400, bottom: 680 },
    ], viewport, 24)).toBe(true);
  });

  it('detects nodes hidden by floating canvas controls after a viewport change', () => {
    const nodes = [{ left: 1160, right: 1260, top: 720, bottom: 840 }];
    const minimap = [{ left: 1140, right: 1320, top: 700, bottom: 850 }];

    expect(hasViewportObstruction(nodes, minimap, 12)).toBe(true);
    expect(hasViewportObstruction(nodes, [
      { left: 900, right: 1080, top: 700, bottom: 850 },
    ], 12)).toBe(false);
  });

  it('reserves the actual occupied edge when a floating panel expands', () => {
    expect(buildViewportPadding(
      { left: 288, right: 1364, top: 64, bottom: 900 },
      [
        {
          edge: 'right',
          rect: { left: 1123, right: 1340, top: 88, bottom: 136 },
        },
        {
          edge: 'bottom',
          rect: { left: 716, right: 1156, top: 645, bottom: 876 },
        },
      ],
      { top: 72, right: 32, bottom: 72, left: 104 },
      12,
    )).toEqual({ top: 72, right: 253, bottom: 267, left: 104 });
  });

  it('pans the viewport by the shortest safe distance without changing zoom', () => {
    expect(getViewportPanToAvoidObstacles(
      [
        { left: 420, right: 520, top: 180, bottom: 300 },
        { left: 1099, right: 1153, top: 641, bottom: 700 },
      ],
      { left: 288, right: 1364, top: 64, bottom: 900 },
      [{ left: 716, right: 1156, top: 645, bottom: 876 }],
      24,
    )).toEqual({ x: 0, y: -79 });
  });

  it('keeps source and generated targets in a stable focus request', () => {
    expect(buildFocusNodeIds('scene:source', ['result:2', 'result:1', 'result:2']))
      .toEqual(['scene:source', 'result:1', 'result:2']);
    expect(buildFocusNodeIds('scene:source', ['scene:source', 'job:1']))
      .toEqual(['scene:source', 'job:1']);
  });

  it('rejects automatic focus after a newer user viewport gesture', () => {
    expect(shouldApplyAutoFocus(3, 4)).toBe(false);
    expect(shouldApplyAutoFocus(4, 4)).toBe(true);
    expect(shouldApplyAutoFocus(5, 4)).toBe(true);
  });

  it('stops responsive auto-fit after the user takes control of the canvas', () => {
    expect(shouldApplyResponsiveFit(0, 0)).toBe(true);
    expect(shouldApplyResponsiveFit(0, 1)).toBe(false);
    expect(shouldApplyResponsiveFit(1, 1)).toBe(false);
  });

  it('does not treat programmatic viewport movement as a user gesture', () => {
    expect(isUserViewportGesture(null)).toBe(false);
    expect(isUserViewportGesture({ type: 'pointerdown' })).toBe(true);
  });

  it('rejects hidden and non-finite canvas sizes before fitting the viewport', () => {
    expect(isUsableCanvasSize({ width: 912, height: 704 })).toBe(true);
    expect(isUsableCanvasSize({ width: 0, height: 704 })).toBe(false);
    expect(isUsableCanvasSize({ width: -1, height: 704 })).toBe(false);
    expect(isUsableCanvasSize({ width: Number.POSITIVE_INFINITY, height: 704 })).toBe(false);
    expect(isUsableCanvasSize({ width: 912, height: Number.NaN })).toBe(false);
  });

  it('reserves enough right padding for the selected node creation handle', () => {
    expect(getCanvasFitPadding()).toEqual({
      top: '72px',
      right: '64px',
      bottom: '72px',
      left: '104px',
    });
  });
});
