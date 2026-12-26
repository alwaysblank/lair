import {
    App,
    Component,
    Editor,
    MarkdownRenderer,
    Plugin,
    editorInfoField,
} from 'obsidian';
import {
    EditorState,
    StateEffect,
    StateField,
} from '@codemirror/state';
import {
    Decoration,
    DecorationSet,
    EditorView,
    WidgetType,
} from '@codemirror/view';

// 1. Define a StateEffect to toggle or update the virtual Base in a given editor
interface VirtualBaseConfig {
    active: boolean;
    baseMarkdown: string; // Either '![[MyBase.base]]' or a ```base code block
    position: 'top' | 'bottom';
}

const setVirtualBaseEffect = StateEffect.define<VirtualBaseConfig>();

// 2. Define the CodeMirror Widget that renders the native Base
class VirtualBaseWidget extends WidgetType {
    private component: Component;

    constructor(
        private app: App,
        private sourcePath: string,
        private baseMarkdown: string
    ) {
        super();
        this.component = new Component();
    }

    // Prevent unnecessary DOM rebuilds when the user types elsewhere in the note
    eq(other: VirtualBaseWidget): boolean {
        return (
            other.baseMarkdown === this.baseMarkdown &&
            other.sourcePath === this.sourcePath
        );
    }

    toDOM(view: EditorView): HTMLElement {
        const container = document.createElement('div');
        container.addClass('virtual-base-widget-container');
        // Prevent editor cursor selection from hijacking clicks inside the Base UI
        container.style.userSelect = 'auto';

        this.component.load();

        // Render the Base natively using Obsidian's MarkdownRenderer
        void MarkdownRenderer.render(
            this.app,
            this.baseMarkdown,
            container,
            this.sourcePath,
            this.component
        );

        return container;
    }

    destroy(dom: HTMLElement): void {
        this.component.unload();
        dom.remove();
    }

    // Allow mouse events inside the Base (filters, sorting, clicking links) to work normally
    ignoreEvent(): boolean {
        return true;
    }
}

// 3. Create the StateField to hold the block decoration without altering document text
function createVirtualBaseField(app: App) {
    return StateField.define<DecorationSet>({
        create() {
            return Decoration.none;
        },
        update(decorations, tr) {
            // Map existing decorations across document edits so positions stay valid
            decorations = decorations.map(tr.changes);

            for (const effect of tr.effects) {
                if (effect.is(setVirtualBaseEffect)) {
                    const { active, baseMarkdown, position } = effect.value;

                    if (!active) {
                        return Decoration.none;
                    }

                    // Resolve the current file's path so `this.file` formulas work inside the Base
                    const mdView = tr.state.field(editorInfoField, false);
                    const sourcePath = mdView?.file?.path ?? '';

                    // Place at position 0 (top of note) or doc.length (bottom of note)
                    const pos = position === 'top' ? 0 : tr.state.doc.length;
                    const side = position === 'top' ? -1 : 1;

                    const widget = Decoration.widget({
                        widget: new VirtualBaseWidget(app, sourcePath, baseMarkdown),
                        block: true, // Required for multi-line widgets in CM6
                        side,
                    });

                    return Decoration.set([widget.range(pos)]);
                }
            }
            return decorations;
        },
        provide: (field) => EditorView.decorations.from(field),
    });
}

// 4. Register the extension and a command to toggle it in the active editor
export default class VirtualBasePlugin extends Plugin {
    private isShown = false;

    async onload() {
        this.registerEditorExtension(createVirtualBaseField(this.app));

        this.addCommand({
            id: 'toggle-virtual-base',
            name: 'Toggle virtual Base in editor (no file changes)',
            editorCallback: (editor: Editor) => {
                // Access the underlying CodeMirror 6 EditorView
                const cmView = (editor as unknown as { cm?: EditorView }).cm;
                if (!cmView) return;

                this.isShown = !this.isShown;

                // Example: Dynamic inline Base querying notes in the same folder
                const dynamicBase = [
                    '```base',
                    'filters:',
                    '  and:',
                    '    - file.inFolder(this.file.folder)',
                    '    - file.path != this.file.path',
                    'views:',
                    '  - type: table',
                    '    name: Related Folder Notes',
                    '    order:',
                    '      - file.name',
                    '      - file.mtime',
                    '```',
                ].join('\n');

                cmView.dispatch({
                    effects: setVirtualBaseEffect.of({
                        active: this.isShown,
                        baseMarkdown: dynamicBase, // Or pass '![[ExistingFile.base]]'
                        position: 'bottom',
                    }),
                });
            },
        });
    }
}
