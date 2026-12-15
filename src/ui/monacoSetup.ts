// Bundle Monaco locally (no CDN) with only the Python grammar, plus ZAP themes.
import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/languages/definitions/python/register';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';

(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

monaco.editor.defineTheme('zap-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '5D6476', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'E4FF3D' },
    { token: 'string', foreground: '86EFAC' },
    { token: 'number', foreground: 'F59E0B' },
    { token: 'type', foreground: '22D3EE' },
    { token: 'identifier', foreground: 'ECEEF3' },
    { token: 'delimiter', foreground: '9AA1B2' },
  ],
  colors: {
    'editor.background': '#0C0E14',
    'editor.foreground': '#ECEEF3',
    'editorLineNumber.foreground': '#3A4050',
    'editorLineNumber.activeForeground': '#E4FF3D',
    'editor.lineHighlightBackground': '#141722',
    'editor.selectionBackground': '#E4FF3D33',
    'editorCursor.foreground': '#E4FF3D',
    'editorIndentGuide.background1': '#1B1F2A',
    'editorGutter.background': '#0C0E14',
    'editorWidget.background': '#10121A',
    'editorWidget.border': '#262B38',
    'scrollbarSlider.background': '#ffffff14',
  },
});
monaco.editor.defineTheme('zap-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '8B909C', fontStyle: 'italic' },
    { token: 'keyword', foreground: '5B6B00', fontStyle: 'bold' },
    { token: 'string', foreground: '047857' },
    { token: 'number', foreground: 'B45309' },
    { token: 'type', foreground: '0E7490' },
    { token: 'delimiter', foreground: '545A68' },
  ],
  colors: {
    'editor.background': '#FFFFFF',
    'editor.foreground': '#0A0B0F',
    'editorLineNumber.foreground': '#C3C5CC',
    'editorLineNumber.activeForeground': '#0A0B0F',
    'editor.lineHighlightBackground': '#F8F7F2',
    'editor.selectionBackground': '#E4FF3D99',
    'editorCursor.foreground': '#0A0B0F',
  },
});

loader.config({ monaco });
export { monaco };
