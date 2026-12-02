import {
  resolveStatusLineVisibility,
  STATUS_LINE_ITEM_IDS,
} from "@t3tools/client-runtime/state/status-line";
import { T, useGT, Var } from "gt-react";
import { ChevronDownIcon } from "lucide-react";

import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import { StatusLineItemsMenuItems } from "../chat/StatusLineItemsMenu";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuTrigger } from "../ui/menu";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function StatusLineRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const enabled = useClientSettings((settings) => settings.composerStatusLineEnabled);
  const colorize = useClientSettings((settings) => settings.composerStatusLineColorize);
  const visibility = useClientSettings(resolveStatusLineVisibility);
  const shown = STATUS_LINE_ITEM_IDS.filter((id) => visibility[id]).length;
  const isDefault = !enabled && !colorize && shown === STATUS_LINE_ITEM_IDS.length;
  return (
    <SettingsRow
      {...searchableSetting("status-line")}
      description={gt(
        "Show model, branch, context window, cost, usage limits, and pace in one line below the composer. Click it for usage limits; right-click to choose what it shows.",
      )}
      resetAction={
        isDefault ? null : (
          <SettingResetButton
            ariaLabel={gt("Reset status line to default")}
            onClick={() =>
              updateClientSettings({
                composerStatusLineEnabled: false,
                composerStatusLineItems: {},
                composerStatusLineColorize: false,
              })
            }
          />
        )
      }
      control={
        <div className="flex items-center gap-2">
          {enabled ? (
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={gt("Status line: {shown} of {total} shown", {
                      shown,
                      total: STATUS_LINE_ITEM_IDS.length,
                    })}
                  />
                }
              >
                <T>
                  <Var>{shown}</Var> of <Var>{STATUS_LINE_ITEM_IDS.length}</Var> on
                </T>
                <ChevronDownIcon aria-hidden />
              </MenuTrigger>
              <MenuPopup align="end">
                <StatusLineItemsMenuItems />
              </MenuPopup>
            </Menu>
          ) : null}
          <Switch
            checked={enabled}
            onCheckedChange={(checked) =>
              updateClientSettings({ composerStatusLineEnabled: Boolean(checked) })
            }
            aria-label={gt("Show status line below the composer")}
          />
        </div>
      }
    />
  );
}
