import {
  resolveStatusLineVisibility,
  setStatusLineItem,
  STATUS_LINE_ITEM_IDS,
  type StatusLineItemId,
} from "@t3tools/client-runtime/state/status-line";
import { msg, type Msg, T, useMessages } from "gt-react";

import {
  getClientSettings,
  updateClientSettings,
  useClientSettings,
} from "../../hooks/useSettings";
import { MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuItem, MenuSeparator } from "../ui/menu";

const STATUS_LINE_ITEM_LABELS: Record<StatusLineItemId, string | Msg> = {
  model: msg("Model"),
  branch: msg("Branch"),
  context: msg("Context window"),
  cost: msg({ context: "status line item: estimated spend in this thread" })`Cost`,
  limits: msg("Usage limits"),
  pace: msg({
    context: "status line item: how fast usage limits are spent compared to time elapsed",
  })`Pace`,
};

/** Menu body that picks status line segments. The status line's menu and Settings share it. */
export function StatusLineItemsMenuItems({ showHide = false }: { readonly showHide?: boolean }) {
  const visibility = useClientSettings(resolveStatusLineVisibility);
  const colorize = useClientSettings((settings) => settings.composerStatusLineColorize);
  const m = useMessages();
  return (
    <>
      <MenuGroup>
        <MenuGroupLabel>
          <T>Show in status line</T>
        </MenuGroupLabel>
        {STATUS_LINE_ITEM_IDS.map((id) => (
          <MenuCheckboxItem
            key={id}
            checked={visibility[id]}
            onCheckedChange={(checked) =>
              updateClientSettings({
                composerStatusLineItems: setStatusLineItem(getClientSettings(), id, checked),
              })
            }
          >
            {m(STATUS_LINE_ITEM_LABELS[id])}
          </MenuCheckboxItem>
        ))}
      </MenuGroup>
      <MenuSeparator />
      <MenuCheckboxItem
        checked={colorize}
        onCheckedChange={(checked) => updateClientSettings({ composerStatusLineColorize: checked })}
      >
        <T>Color by usage</T>
      </MenuCheckboxItem>
      {showHide ? (
        <>
          <MenuSeparator />
          <MenuItem onClick={() => updateClientSettings({ composerStatusLineEnabled: false })}>
            <T>Hide status line</T>
          </MenuItem>
        </>
      ) : null}
    </>
  );
}
