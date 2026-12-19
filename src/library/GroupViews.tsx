// How Library groups look in the Strip and the grid (ADR 0013, prototype variant A): an expanded group is one tinted
// frame around its members with a tab on its edge (▾, the name, the count); a collapsed group is one stack the size
// of a thumbnail, its most recently changed image in front with two card edges behind. Plus the selection bar, the
// Undo notice of a group action and the Group settings popover.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ImageCard, Thumb } from "./ImageCard";
import { GROUP_NAME_MAX, groupLabel, type LibraryBlock, type LibraryGroup } from "./libraryGroups";
import { formatTime, type LibraryImage } from "./libraryModel";
import type { ThumbnailLoader } from "./thumbnails";

/** The plain frame of a group with no colour. */
export const PLAIN_GROUP_COLOR = "var(--group-plain)";

export interface BlockHandlers {
  onClick: (event: React.MouseEvent, image: LibraryImage) => void;
  onCopy: (image: LibraryImage) => void;
  onDelete: (image: LibraryImage) => void;
  onMenu?: (event: React.MouseEvent, image: LibraryImage) => void;
  /** A click on a collapsed group's stack (a plain click expands it; Ctrl/Shift pick the whole group). */
  onStackClick: (event: React.MouseEvent, group: LibraryGroup) => void;
  /** A right-click on a group's tab, frame or stack. */
  onGroupMenu: (event: React.MouseEvent, group: LibraryGroup) => void;
  onToggleGroupCollapsed: (group: LibraryGroup) => void;
  onRename: (group: LibraryGroup, name: string) => void;
  /** The "+N with Premium" hint on a group the Free tier's Library cap cut (ticket 17): shows the upgrade card. */
  onHiddenHint?: () => void;
}

/** "+2 with Premium": the members of `group` the Library cap hides (Microsoft Store ticket 17); "" when none. */
export function hiddenHint(group: LibraryGroup): string {
  const n = group.hiddenMembers?.length ?? 0;
  return n > 0 ? `+${n} with Premium` : "";
}

interface BlocksProps extends BlockHandlers {
  blocks: readonly LibraryBlock[];
  loader: ThumbnailLoader;
  currentPath: string | null;
  selected: ReadonlySet<string>;
  /** The grid shows times under the thumbnails. */
  showDetails?: boolean;
}

/** The Library's images and groups, in order. */
export function LibraryBlocks(props: BlocksProps) {
  const { blocks, loader, currentPath, selected, showDetails } = props;
  return (
    <>
      {blocks.map((block) => {
        if (block.kind === "image") {
          const { image } = block;
          return (
            <ImageCard
              key={image.path}
              image={image}
              loader={loader}
              current={image.path === currentPath}
              selected={selected.has(image.path)}
              showDetails={showDetails}
              onClick={props.onClick}
              onCopy={props.onCopy}
              onDelete={props.onDelete}
              onMenu={props.onMenu}
            />
          );
        }
        const { group } = block;
        return group.record.collapsed ? (
          <GroupStack key={`group:${group.record.id}`} {...props} group={group} />
        ) : (
          <GroupFrame key={`group:${group.record.id}`} {...props} group={group} />
        );
      })}
    </>
  );
}

const colorOf = (group: LibraryGroup) => group.record.color ?? PLAIN_GROUP_COLOR;

function GroupFrame(props: BlocksProps & { group: LibraryGroup }) {
  const { group, loader, currentPath, selected, showDetails } = props;
  return (
    <div
      className="lib-group"
      role="group"
      aria-label={`Group ${groupLabel(group.record)}`}
      style={{ "--group-color": colorOf(group) } as React.CSSProperties}
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest(".lib-card")) return; // a thumbnail's own menu
        event.preventDefault();
        props.onGroupMenu(event, group);
      }}
    >
      <GroupTab {...props} group={group} />
      <div className="lib-group-members" role="list">
        {group.members.map((image) => (
          <ImageCard
            key={image.path}
            image={image}
            loader={loader}
            current={image.path === currentPath}
            selected={selected.has(image.path)}
            showDetails={showDetails}
            onClick={props.onClick}
            onCopy={props.onCopy}
            onDelete={props.onDelete}
            onMenu={props.onMenu}
          />
        ))}
      </div>
    </div>
  );
}

/** The tab on a group's frame: ▾ (collapse), the name (double-click to rename) and the count. */
function GroupTab({ group, onToggleGroupCollapsed, onRename, onGroupMenu, onHiddenHint }: BlockHandlers & { group: LibraryGroup }) {
  const [renaming, setRenaming] = useState(false);
  const { record } = group;
  return (
    <div
      className="lib-group-tab"
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onGroupMenu(event, group);
      }}
    >
      <button type="button" className="lib-group-toggle" aria-label={`Collapse group ${groupLabel(record)}`} title="Collapse" onClick={() => onToggleGroupCollapsed(group)}>
        ▾
      </button>
      {renaming ? (
        <NameInput
          initial={record.name}
          onDone={(name) => {
            setRenaming(false);
            if (name !== null) onRename(group, name);
          }}
        />
      ) : (
        <span className="lib-group-name" data-unnamed={record.name === ""} title="Double-click to rename" onDoubleClick={() => setRenaming(true)}>
          {groupLabel(record)}
        </span>
      )}
      <span className="lib-group-count">· {group.members.length}</span>
      {hiddenHint(group) && (
        <button
          type="button"
          className="lib-group-hidden"
          title="More images in this group are in your Library folder. Upgrade to see them here."
          onClick={onHiddenHint}
        >
          · {hiddenHint(group)}
        </button>
      )}
    </div>
  );
}

/** A name field that commits on Enter or leaving it, and gives null on Escape. */
function NameInput({ initial, onDone, label = "Group name" }: { initial: string; onDone: (name: string | null) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  return (
    <input
      ref={ref}
      className="lib-group-rename"
      aria-label={label}
      defaultValue={initial}
      maxLength={GROUP_NAME_MAX}
      placeholder="Unnamed"
      onKeyDown={(event) => {
        event.stopPropagation(); // the editor's shortcuts are not for this field
        if (event.key === "Enter") finish(event.currentTarget.value);
        if (event.key === "Escape") finish(null);
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}

/** A collapsed group: one thumbnail's space, its most recently changed image in front. */
function GroupStack({ group, loader, currentPath, selected, showDetails, onStackClick, onGroupMenu }: BlocksProps & { group: LibraryGroup }) {
  const front = group.members[0]!;
  const paths = group.members.map((m) => m.path);
  const isSelected = paths.every((p) => selected.has(p));
  const isCurrent = currentPath !== null && paths.includes(currentPath);
  const label = groupLabel(group.record);
  return (
    <div
      className="lib-card lib-stack"
      role="listitem"
      data-current={isCurrent}
      data-selected={isSelected}
      style={{ "--group-color": colorOf(group) } as React.CSSProperties}
      onContextMenu={(event) => {
        event.preventDefault();
        onGroupMenu(event, group);
      }}
    >
      <button
        type="button"
        className="lib-open"
        aria-label={`Group ${label}, ${group.members.length} images${hiddenHint(group) ? ` (${hiddenHint(group)})` : ""}, collapsed. Click to expand`}
        aria-pressed={isSelected}
        onClick={(event) => onStackClick(event, group)}
      >
        <Thumb image={front} loader={loader} />
        <span className="lib-stack-count">×{group.members.length}</span>
        {showDetails ? (
          <span className="lib-details">
            <span className="lib-stack-name" data-unnamed={group.record.name === ""}>▸ {label}</span> · changed {formatTime(group.sortAt)}
            {hiddenHint(group) && <span className="lib-group-hidden"> · {hiddenHint(group)}</span>}
          </span>
        ) : (
          <span className="lib-stack-label">
            <span className="lib-stack-name" data-unnamed={group.record.name === ""}>▸ {label}</span>
            <span className="lib-group-count">· {group.members.length}</span>
            {hiddenHint(group) && <span className="lib-group-hidden"> · {hiddenHint(group)}</span>}
          </span>
        )}
      </button>
    </div>
  );
}

// --- The selection bar ----------------------------------------------------------------------------------

export interface SelectionOffers {
  group: boolean;
  remove: boolean;
  ungroup: boolean;
}

/** What the Strip shows over the canvas's bottom edge while thumbnails are selected; the grid shows the same in its header. */
export function SelectionButtons(props: {
  summary: string;
  deleteLabel: string;
  offers: SelectionOffers;
  onGroup: () => void;
  onRemove: () => void;
  onUngroup: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const { offers } = props;
  return (
    <>
      <span className="lib-selection-count">{props.summary}</span>
      <button type="button" className="primary" disabled={!offers.group} onClick={props.onGroup}>
        Group
      </button>
      <button type="button" disabled={!offers.remove} onClick={props.onRemove}>
        Remove from group
      </button>
      <button type="button" disabled={!offers.ungroup} onClick={props.onUngroup}>
        Ungroup
      </button>
      <button type="button" className="danger" onClick={props.onDelete}>
        {props.deleteLabel}
      </button>
      <button type="button" onClick={props.onClear}>
        Clear Selection
      </button>
    </>
  );
}

/** "Grouped 4 images. Undo": like the delete notice, a way back without a dialog first. */
export function GroupNotice({ text, onUndo }: { text: string; onUndo: () => void }) {
  return (
    <div className="undo-notice group-notice" role="group" aria-label="Group change">
      <span role="status">{text}</span>
      <button type="button" aria-label="Undo group change" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

// --- Group settings ---------------------------------------------------------------------------------------

/** The popover a group's right-click menu opens: its name, colour, Collapse/Expand and Ungroup. */
export function GroupSettings(props: {
  at: { x: number; y: number };
  group: LibraryGroup;
  colors: readonly string[];
  onRename: (name: string) => void;
  onColor: (color: string | null) => void;
  onToggleCollapsed: () => void;
  onUngroup: () => void;
  onClose: () => void;
}) {
  const { group, colors, at, onClose } = props;
  const ref = useRef<HTMLDivElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const commitName = () => {
    const value = name.current?.value ?? group.record.name;
    if (value.trim() !== group.record.name) props.onRename(value);
  };
  const latest = useRef({ commitName, onClose });
  latest.current = { commitName, onClose };
  useEffect(() => {
    name.current?.focus();
    const away = (event: MouseEvent) => {
      if (ref.current?.contains(event.target as Node)) return;
      latest.current.commitName();
      latest.current.onClose();
    };
    window.addEventListener("mousedown", away, true);
    return () => window.removeEventListener("mousedown", away, true);
  }, []);
  // Kept inside the window.
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const { width, height } = box.getBoundingClientRect();
    box.style.left = `${Math.max(4, Math.min(at.x, window.innerWidth - width - 4))}px`;
    box.style.top = `${Math.max(4, Math.min(at.y, window.innerHeight - height - 4))}px`;
  }, [at]);
  const close = () => {
    commitName();
    onClose();
  };
  return (
    <div
      className="group-settings"
      role="dialog"
      aria-label="Group settings"
      ref={ref}
      style={{ left: at.x, top: at.y }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" || event.key === "Enter") close();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <h3>Group settings</h3>
      <label>
        Name (optional)
        <input ref={name} type="text" defaultValue={group.record.name} maxLength={GROUP_NAME_MAX} placeholder="Unnamed" />
      </label>
      <span className="group-settings-label">Colour</span>
      <div className="group-settings-colors" role="radiogroup" aria-label="Group colour">
        <button
          type="button"
          role="radio"
          aria-checked={group.record.color === null}
          aria-label="No colour"
          className="group-color-none"
          onClick={() => props.onColor(null)}
        />
        {[...new Set(colors)].map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={group.record.color === color}
            aria-label={color}
            style={{ background: color }}
            onClick={() => props.onColor(color)}
          />
        ))}
      </div>
      <div className="group-settings-actions">
        <button type="button" onClick={props.onToggleCollapsed}>
          {group.record.collapsed ? "Expand" : "Collapse"}
        </button>
        <button type="button" onClick={() => (props.onUngroup(), onClose())}>
          Ungroup
        </button>
        <span className="spacer" />
        <button type="button" className="primary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  );
}
