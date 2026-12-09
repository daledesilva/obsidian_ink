import './pen-selector-bar.scss';
import * as React from 'react';
import classNames from 'classnames';
import Sortable from 'sortablejs';
import type InkPlugin from 'src/main';
import { getGlobals } from 'src/stores/global-store';
import type { InkCanvasEditor } from 'src/ink-canvas/types';
import { PlusIcon } from 'src/graphics/icons/plus-icon';
import { TooltipButton } from 'src/components/jsx-components/tooltip-button/tooltip-button';
import { PenManagerModal } from 'src/components/dom-components/modals/pen-manager-modal/pen-manager-modal';
import { PEN_DISPLAY_ICON_DEFS } from 'src/pens/pen-display-icons';
import {
	buildInkStrokeStylePartialForPen,
	saveInkPens,
	setActiveInkPenId,
	useActiveInkPenId,
	useInkPens,
} from 'src/pens/pen-store';
import {
	getInkPenSwatchCssVarName,
	getInkPenSwatchFgCssVarName,
	parsePenDisplayIconId,
	type InkPenDefinition,
	type PenDisplayIconId,
} from 'src/pens/pen-types';

////////
////////

export interface PenSelectorBarProps {
	getEditor: () => InkCanvasEditor | undefined;
	/** Called when picking a pen switches the editor into draw mode. */
	onActivateDrawTool?: () => void;
	/** Called whenever the active pen changes (so Boox overlay can update stroke thickness). */
	onPenChanged?: (pen: InkPenDefinition) => void;
	plugin?: InkPlugin;
}

function PenDisplayIcon({ iconId }: { iconId: PenDisplayIconId }): React.JSX.Element {
	const def = PEN_DISPLAY_ICON_DEFS[iconId];
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 24 24"
			fill={def.filled ? 'currentColor' : 'none'}
			stroke={def.filled ? 'none' : 'currentColor'}
			strokeWidth="2.4"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			{def.paths.map((d) => <path key={d} d={d} />)}
		</svg>
	);
}

export const PenSelectorBar: React.FC<PenSelectorBarProps> = (props) => {
	const pens = useInkPens();
	const activePenId = useActiveInkPenId();

	const resolvePlugin = (): InkPlugin | undefined => {
		if (props.plugin) return props.plugin;
		try {
			return getGlobals().plugin;
		} catch {
			return undefined;
		}
	};

	const applyPenToEditor = (pen: InkPenDefinition) => {
		const editor = props.getEditor();
		if (editor) {
			editor.setStrokeStyle(buildInkStrokeStylePartialForPen(pen));
			if (editor.getCurrentTool() !== 'draw') {
				editor.setTool('draw');
			}
		}
		props.onActivateDrawTool?.();
		props.onPenChanged?.(pen);
	};

	const scrollRef = React.useRef<HTMLDivElement>(null);
	const pensRef = React.useRef(pens);
	pensRef.current = pens;

	// Drag-to-reorder: Sortable moves the DOM node, so undo that move and let React
	// re-render from the saved pen order instead.
	React.useEffect(() => {
		const containerEl = scrollRef.current;
		if (!containerEl) return;
		const sortable = Sortable.create(containerEl, {
			draggable: '.ink_pen-pill',
			animation: 120,
			delay: 150,
			delayOnTouchOnly: true,
			fallbackTolerance: 3,
			onEnd: (event) => {
				const { item, oldDraggableIndex, newDraggableIndex } = event;
				if (oldDraggableIndex === undefined || newDraggableIndex === undefined) return;
				item.remove();
				const siblings = Array.from(containerEl.querySelectorAll(':scope > .ink_pen-pill'));
				const anchorEl = siblings[oldDraggableIndex] ?? containerEl.querySelector(':scope > .ink_pen-add-button');
				containerEl.insertBefore(item, anchorEl);
				if (oldDraggableIndex === newDraggableIndex) return;
				const plugin = resolvePlugin();
				if (!plugin) return;
				const nextPens = [...pensRef.current];
				const [moved] = nextPens.splice(oldDraggableIndex, 1);
				nextPens.splice(newDraggableIndex, 0, moved);
				void saveInkPens(plugin, nextPens);
			},
		});
		return () => sortable.destroy();
	}, []);

	const handleSelectPen = (pen: InkPenDefinition) => {
		setActiveInkPenId(pen.id, resolvePlugin());
		applyPenToEditor(pen);
	};

	const handleOpenModal = (initialView: 'create' | 'manage' | 'edit', editPenId?: string) => {
		const plugin = resolvePlugin();
		if (!plugin) return;
		new PenManagerModal(plugin, {
			initialView,
			editPenId,
			onPenSelected: (pen) => {
				applyPenToEditor(pen);
			},
		}).open();
	};

	return (
		<div className="ink_pen-bar" role="toolbar" aria-label="Pen types">
			<div className="ink_pen-bar-scroll" ref={scrollRef}>
				{pens.map((pen) => {
					const isSelected = pen.id === activePenId;
					const iconId = parsePenDisplayIconId(pen.display);
					const swatchBg = `var(${getInkPenSwatchCssVarName(pen.id)})`;
					const swatchFg = `var(${getInkPenSwatchFgCssVarName(pen.id)})`;
					return (
						<button
							key={pen.id}
							type="button"
							className={classNames('ink_pen-pill', isSelected && 'is-selected')}
							aria-label={pen.name}
							aria-pressed={isSelected}
							title={`${pen.name} (right-click to edit)`}
							style={{
								backgroundColor: swatchBg,
								color: swatchFg,
							}}
							onClick={() => handleSelectPen(pen)}
							onContextMenu={(event) => {
								event.preventDefault();
								handleOpenModal('edit', pen.id);
							}}
						>
							{iconId ? (
								<PenDisplayIcon iconId={iconId} />
							) : (
								<span className="ink_pen-pill-display">{pen.display}</span>
							)}
						</button>
					);
				})}
				<TooltipButton
					tooltip="Add or manage pens"
					className="ink_pen-add-button"
					onClick={() => handleOpenModal('manage')}
				>
					<PlusIcon />
				</TooltipButton>
			</div>
		</div>
	);
};

export default PenSelectorBar;
