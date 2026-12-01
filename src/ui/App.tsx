import { arrangeClasses } from '../adapters/elk-layout';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { GridLayout } from '../adapters/grid-layout';
import { MermaidParser } from '../adapters/mermaid-parser';
import { BasicMermaidParser } from '../adapters/basic-mermaid-parser';
import { loadMermaidRuntime } from '../adapters/mermaid-runtime';
import { DiagramStore } from '../core/diagram-store';
import { MermaidPreview } from './MermaidPreview';
import { MermaidRenderer } from '../adapters/mermaid-renderer';
import { LocalFileManager } from '../adapters/local-file-manager';
import { DiagramCanvas } from './DiagramCanvas';
import { CanvasSvgRenderer } from '../adapters/canvas-svg-renderer';
import { SvgImageExporter, type ImageFormat } from '../adapters/svg-image-exporter';
import { isAbortError, saveBlob } from '../adapters/download-blob';
import { grayscaleBlob, type ColorMode } from '../adapters/grayscale-image';
import type { IFileManager, IImageExporter } from '../core/contracts';
import { nodeIds } from '../core/types';
import { AlignmentSnap } from '../adapters/alignment-snap';
import { writeRoute, writeSequenceOffset, writeRouteAnchors } from '../core/route-editing';
import type { RouteAnchors } from '../core/manual-routes';
import { canvasEdges } from '../core/diagram-geometry';
import { LayoutInteraction } from '../core/layout-interaction';

const CLASS_EXAMPLE = `classDiagram
  class User {
    +name: string
    +login()
  }
  User <|-- Session1
  User --|> Session2
  User *-- Session3
  User o-- Session4

  User2 --> Session5
  User2 -- Session6
  User2 ..> Session7
  User2 ..|> Session8
  
  Session2 --> Session2`;

const SEQUENCE_EXAMPLE = `sequenceDiagram
participant User
participant Server

User->>Server: login()
activate Server
Server-->>User: token
deactivate Server

alt valid token
  User --> Server: getProfile()
else expired
  Server -> User: unauthorized
end
User -> User : ee
Server --> Server : ff
User-)Server: async request
Server--)User: async event
User-xServer: failed delivery
Server--xUser: failed reply`;

const snap: AlignmentSnap = new AlignmentSnap(() => store.getSnapshot());
const interaction = new LayoutInteraction();
const store: DiagramStore = new DiagramStore(new MermaidParser(new BasicMermaidParser(), await loadMermaidRuntime()), new GridLayout(), SEQUENCE_EXAMPLE, snap,
  (model, boxes, added) => interaction.complete(arrangeClasses(model, boxes, added)));

const defaultFiles = new LocalFileManager();
const renderer = new MermaidRenderer();
const defaultExporter = new SvgImageExporter(new CanvasSvgRenderer(), 2);
const EXPORT_FILE: Record<ImageFormat, string> = { png: 'diagram.png', jpeg: 'diagram.jpg' };
const DISCARD_MESSAGE = '저장하지 않은 변경이 있어요. 계속하면 지금 작업이 사라져요. 계속할까요?';
const SAVE_BLOCKED_MESSAGE = '코드 오류를 수정한 뒤 저장하세요.';
const EDITED_WHILE_OPENING = '파일을 불러오는 사이 문서가 바뀌어 파일을 열지 않았어요. 다시 열어 주세요.';

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

interface AppProps {
  exporter?: IImageExporter;
  saveImage?: (filename: string, produce: () => Promise<Blob>) => Promise<void>;
  toGrayscale?: (image: Blob) => Promise<Blob>;
  files?: IFileManager & { reset?(): void };
}

export function App({
  exporter = defaultExporter, saveImage = saveBlob, toGrayscale = grayscaleBlob, files = defaultFiles,
}: AppProps = {}) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  const [nodeName, setNodeName] = useState('');
  const [standard, setStandard] = useState(false);
  const [fileError, setFileError] = useState('');
  const [importDraft, setImportDraft] = useState<string | null>(null);
  const [importError, setImportError] = useState('');
  const importDialog = useRef<HTMLDialogElement>(null);
  const importFileInput = useRef<HTMLInputElement>(null);
  const isImportOpen = importDraft !== null;
  useLayoutEffect(() => {
    const dialog = importDialog.current;
    if (!isImportOpen || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [isImportOpen]);
  const [savedSource, setSavedSource] = useState(() => store.getSnapshot().source);
  const dirty = snapshot.source !== savedSource;
  const [snapEnabled, setSnapEnabled] = useState(true);
  // 사용자 명령으로 문서가 실제로 바뀐 횟수. 백그라운드 자동 배치와, 아무것도 바꾸지 않았거나 실패한 명령은 세지 않는다.
  // 파일을 읽는 사이 사용자가 편집했는지 판단할 때 쓴다.
  const userEdits = useRef(0);
  function edit(command: () => void) {
    const before = store.getSnapshot();
    try {
      command();
    } finally {
      if (store.getSnapshot() !== before) userEdits.current++;
    }
  }
  const byUser = <A extends unknown[]>(command: (...args: A) => void) => (...args: A) => edit(() => command(...args));
  function updateRoute(key: string, points: Array<{ x: number; y: number }>, offsetY?: number, anchors?: RouteAnchors) {
    const current = store.getSnapshot();
    if (current.error) throw new Error('코드 오류를 수정한 뒤 편집하세요.');
    if (!canvasEdges(current).some(edge => edge.key === key)) throw new Error('없는 간선입니다.');
    let source = writeRoute(current.source, key, points);
    if (offsetY !== undefined) source = writeSequenceOffset(source, key, offsetY);
    if (anchors !== undefined) source = writeRouteAnchors(source, key, anchors);
    store.updateSource(source);
    const error = store.getSnapshot().error;
    if (error) throw new Error(error);
  }
  const typing = useRef({ group: Symbol(), lastInput: -Infinity });
  function editCode(source: string) {
    const now = performance.now();
    if (now - typing.current.lastInput > 700) typing.current.group = Symbol();
    typing.current.lastInput = now;
    edit(() => store.updateSource(source, typing.current.group));
  }

  const confirmDiscard = () => !dirty || window.confirm(DISCARD_MESSAGE);
  const documentGeneration = useRef(0);
  const opened = () => {
    documentGeneration.current++;
    files.reset?.();
    setSavedSource(store.getSnapshot().source);
  };
  const openDocument = (source: string) => {
    if (!confirmDiscard()) return false;
    edit(() => store.openSource(source));
    opened();
    setFileError('');
    return true;
  };

  const request = useRef(0);
  const closeImport = () => {
    request.current++;
    setImportDraft(null);
  };
  const openFile = async (file: File | undefined, fromDialog = false) => {
    if (!file || !confirmDiscard()) return;
    const ticket = ++request.current;
    // 읽는 사이 사용자가 편집했으면 파일로 덮지 않는다. 백그라운드 자동 배치(revision·배치 주석 변경)는 막지 않는다.
    const edits = userEdits.current;
    try {
      const source = await files.read(file);
      if (ticket !== request.current) return;
      const report = fromDialog ? setImportError : setFileError;
      if (edits !== userEdits.current) {
        report(EDITED_WHILE_OPENING);
        return;
      }
      edit(() => store.openSource(source));
      opened();
      setFileError('');
      if (fromDialog) {
        setImportError('');
        closeImport();
      }
    } catch (error) {
      if (ticket === request.current) {
        const report = fromDialog ? setImportError : setFileError;
        report(`열 수 없는 파일이에요. ${message(error)}`);
      }
    }
  };

  const [saveBlocked, setSaveBlocked] = useState(false);
  useEffect(() => { if (!snapshot.error) setSaveBlocked(false); }, [snapshot.error]);
  const saving = useRef(false);
  const saveFile = async () => {
    if (saving.current) return;
    const { source, error } = store.getSnapshot();
    if (error) {
      setSaveBlocked(true);
      return;
    }
    const generation = documentGeneration.current;
    saving.current = true;
    try {
      await files.write(store.getPersistedSource());
      if (generation !== documentGeneration.current) return;
      setSavedSource(source);
      setFileError('');
    } catch (failure) {
      if (!isAbortError(failure)) setFileError(`파일을 저장하지 못했습니다: ${message(failure)}`);
    } finally {
      saving.current = false;
    }
  };

  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<ImageFormat>('png');
  const [exportColor, setExportColor] = useState<ColorMode>('color');
  const [exporting, setExporting] = useState(false);
  const exportRequest = useRef(0);
  const canExport = !snapshot.error && nodeIds(snapshot.model).length > 0;
  const closeExport = () => {
    ++exportRequest.current; // 진행 중인 내보내기 결과는 버린다.
    setExporting(false);
    setExportOpen(false);
  };
  const exportImage = async () => {
    const ticket = ++exportRequest.current;
    const format = exportFormat;
    const color = exportColor;
    setExporting(true);
    try {
      await saveImage(EXPORT_FILE[format], async () => {
        const exported = await exporter.export(store.getSnapshot(), format);
        const blob = color === 'grayscale' ? await toGrayscale(exported) : exported;
        if (ticket !== exportRequest.current) throw new DOMException('내보내기를 취소했습니다.', 'AbortError');
        return blob;
      });
      if (ticket !== exportRequest.current) return;
      setExportOpen(false);
      setFileError('');
    } catch (error) {
      if (ticket === exportRequest.current && !isAbortError(error)) {
        setFileError(`이미지를 내보내지 못했습니다: ${message(error)}`);
      }
    } finally {
      if (ticket === exportRequest.current) setExporting(false);
    }
  };

  const shortcuts = useRef({ saveFile, exportOpen });
  shortcuts.current = { saveFile, exportOpen };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return;
      if (event.target instanceof Element && event.target.closest('.import-dialog')) return;
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        if (!event.repeat) void shortcuts.current.saveFile();
        return;
      }
      if (shortcuts.current.exportOpen || event.target instanceof HTMLInputElement) return;
      const undo = key === 'z' && !event.shiftKey;
      const redo = (key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey);
      if (!undo && !redo) return;
      event.preventDefault();
      typing.current.lastInput = -Infinity;
      edit(undo ? store.undo : store.redo);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true; // preventDefault를 무시하는 이전 브라우저용
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);


  //코드 영역 좌측에 줄 표시 스크롤 동기화
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lineNumbersRef = useRef<HTMLDivElement>(null);
  const syncScroll = () => {
    const textarea = textareaRef.current;

    if (!textarea || !lineNumbersRef.current) return;

    lineNumbersRef.current.style.transform =
      `translateY(${-textarea.scrollTop}px)`;
  };
  //에러 줄 번호 추출
  const errorLine = snapshot.error ?
    Number(snapshot.error.match(/^(\d+)행:/)?.[1]) || null
    : null;

  //코드 영역에서 커서 위치 저장
  const selectionRef = useRef<{
    start: number;
    end: number;
    direction: 'forward' | 'backward' | 'none';
  } | null>(null);

  //const composing = useRef(false);
  //const [compositionTick, setCompositionTick] = useState(0);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    const selection = selectionRef.current;

    if (!textarea || !selection) return;
    if (document.activeElement !== textarea) return;

    textarea.setSelectionRange(
      selection.start,
      selection.end,
      selection.direction
    );
  }, [snapshot.source]);



  return <main className="app">
    <header className="app-header">
      <div>
        <h1>UML Editor</h1>
      </div>
      <div className="actions">
        <button onClick={() => openDocument(CLASS_EXAMPLE)}>클래스 예제</button>
        <button onClick={() => openDocument(SEQUENCE_EXAMPLE)}>시퀀스 예제</button>
        <button disabled={!store.canUndo()} onClick={byUser(store.undo)} title="Ctrl+Z">Undo</button>
        <button disabled={!store.canRedo()} onClick={byUser(store.redo)} title="Ctrl+Shift+Z">Redo</button>
      </div>
    </header>
    <div className="toolbar">
      <button onClick={() => openDocument('sequenceDiagram')}>새로 만들기</button>
      <button onClick={() => { setImportDraft(''); setImportError(''); }}>가져오기</button>
      {importDraft !== null && <dialog ref={importDialog} className="modal import-dialog" aria-label="Mermaid 가져오기"
        onCancel={event => { event.preventDefault(); closeImport(); }}>
        <form
          onSubmit={event => {
            event.preventDefault();
            try {
              if (openDocument(importDraft)) closeImport();
            } catch (error) { setImportError(message(error)); }
          }}>
          <h2>Mermaid 가져오기</h2>
          <textarea aria-label="가져올 Mermaid 코드" autoFocus value={importDraft}
            onChange={event => { request.current++; setImportDraft(event.target.value); setImportError(''); }} />
          {importError && <p role="alert">{importError}</p>}
          <input ref={importFileInput} hidden type="file" accept=".mmd,.txt,text/plain"
            onChange={event => { void openFile(event.target.files?.[0], true); event.target.value = ''; }} />
          <div className="modal-actions">
            <button type="button" onClick={closeImport}>취소</button>
            <button type="button" onClick={() => importFileInput.current?.click()}>파일 선택</button>
            <button disabled={!importDraft.trim()}>코드 가져오기</button>
          </div>
        </form>
      </dialog>}
      <label className="file-input">.mmd 열기<input type="file" accept=".mmd,.txt,text/plain"
        onChange={(event) => { void openFile(event.target.files?.[0]); event.target.value = ''; }} /></label>
      <button disabled={Boolean(snapshot.error)} onClick={() => void saveFile()} title="Ctrl+S">파일 저장</button>
      <button disabled={!canExport} onClick={() => setExportOpen(true)}>내보내기</button>
      {exportOpen && <div className="modal-backdrop"
        onClick={event => { if (event.target === event.currentTarget) closeExport(); }}
        onKeyDown={event => { if (event.key === 'Escape') closeExport(); }}>
        <div role="dialog" aria-modal="true" aria-labelledby="export-title" className="modal">
          <h2 id="export-title">이미지 내보내기</h2>
          <fieldset>
            <legend>이미지 형식</legend>
            {(['png', 'jpeg'] as const).map(format => <label key={format}>
              <input type="radio" name="export-format" value={format} autoFocus={exportFormat === format}
                checked={exportFormat === format} onChange={() => setExportFormat(format)} />
              {format === 'png' ? 'PNG' : 'JPG'}
            </label>)}
          </fieldset>
          <fieldset>
            <legend>색상</legend>
            {(['color', 'grayscale'] as const).map(color => <label key={color}>
              <input type="radio" name="export-color" value={color}
                checked={exportColor === color} onChange={() => setExportColor(color)} />
              {color === 'color' ? '컬러' : '흑백'}
            </label>)}
          </fieldset>
          <div className="modal-actions">
            <button onClick={closeExport}>취소</button>
            <button className="primary" disabled={!canExport || exporting} onClick={() => void exportImage()}>
              {exporting ? '내보내는 중…' : '이미지 저장'}
            </button>
          </div>
        </div>
      </div>}
      {(saveBlocked && snapshot.error) ? <span role="alert">{SAVE_BLOCKED_MESSAGE}</span>
        : fileError && <span role="alert">{fileError}</span>}
      <button onClick={() => setStandard(!standard)}>{standard ? '편집 캔버스' : 'Mermaid 미리보기'}</button>
      <form onSubmit={event => {
        event.preventDefault();
        try {
          edit(() => store.addNode(nodeName));
          setNodeName('');
          setFileError('');
        } catch (error) { setFileError(String(error)); }
      }}>
        <input aria-label="새 객체 이름" placeholder="새 객체 이름" value={nodeName}
          onChange={event => setNodeName(event.target.value)} />
        <button disabled={!nodeName || Boolean(snapshot.error)}>객체 추가</button>
      </form>
      <span data-testid="document-status" data-revision={snapshot.revision}>{snapshot.model.kind === 'class' ? 'Class' : 'Sequence'}{dirty ? ' · 저장 안 됨' : ''}</span>
      <label><input type="checkbox" checked={snapEnabled} onChange={event => {
        snap.enabled = event.target.checked; setSnapEnabled(event.target.checked);
      }} /> 노드·간선 스냅</label>
    </div>
    <div className="workspace">
      <section className="code-panel">
        <div className="panel-heading">Mermaid 코드</div>
        <div className="code-editor">
          <div className="line-numbers" aria-hidden="true">
            <div ref={lineNumbersRef}>
              {snapshot.source.split('\n').map((_, index) => (
                <div key={index} className={errorLine === index + 1 ? 'error-line' : ''}>
                  {index + 1}
                </div>
              ))}
            </div>
          </div>
          <textarea className="code-input-area"
            aria-label="Mermaid 코드"
            ref={textareaRef}
            spellCheck="false"
            value={snapshot.source}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
                  event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
              const textarea = event.currentTarget;
              const { value, selectionStart: start, selectionEnd: end } = textarea;
              const lineStart = value.lastIndexOf('\n', start - 1) + 1;
              const indent = value.slice(lineStart, start).match(/^[\t ]*/)?.[0] ?? '';
              if (!indent) return;
              event.preventDefault();
              const insertion = '\n' + indent;
              const caret = start + insertion.length;
              selectionRef.current = { start: caret, end: caret, direction: 'none' };
              // A newline and its indentation form one undo step, separate from surrounding typing.
              typing.current.lastInput = -Infinity;
              editCode(value.slice(0, start) + insertion + value.slice(end));
              typing.current.lastInput = -Infinity;
            }}
            onBlur={() => {
              typing.current.lastInput = -Infinity;
              selectionRef.current = null;
            }}
            onChange={(event) => {
              const textarea = event.currentTarget;

              selectionRef.current = {
                start: textarea.selectionStart,
                end: textarea.selectionEnd,
                direction: textarea.selectionDirection
              };

              editCode(textarea.value);
            }}
            onScroll={syncScroll} />
        </div>
        <div className={snapshot.error ? 'feedback error' : 'feedback'}>
          {snapshot.error ?? '문법 오류 없음'}
        </div>
      </section>
      <section className="canvas-panel">
        <div className="panel-heading">{standard ? 'Mermaid 미리보기' : '편집 캔버스'}</div>
        {standard ? <MermaidPreview document={snapshot} renderer={renderer} /> : <DiagramCanvas document={snapshot} disabled={Boolean(snapshot.error)}
          onMove={byUser(store.moveNode)} onResize={byUser(store.resizeNode)}
          onRouteChange={byUser(updateRoute)} onError={setFileError}
          onInteractionStart={() => interaction.begin()}
          snapNode={(point, id) => snap.snapWithGuides(point, id, store.getSnapshot().layout)}
          onChangeNodeColor={byUser(store.setNodeColor)} />}
      </section>
    </div>
  </main>;
}
