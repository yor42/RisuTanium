<script lang="ts">
    import { language } from "src/lang";
    import { copyPlainText } from "src/ts/chatCopy";
    import { downloadNotice } from "src/ts/exportNotice";
    import Button from "src/lib/UI/GUI/Button.svelte";
    import { DBState } from 'src/ts/stores.svelte';
    import { alertMd, alertNormal, alertPlain } from "src/ts/alert";
    import { downloadFile, getRequestLogText } from "src/ts/globalApi.svelte";
    import { appVer, getDatabase } from "src/ts/storage/database.svelte";
    import { isNodeServer, isTauri } from "src/ts/platform";
    import { isUsageKey } from "src/ts/usage/usageLedger";
    import { buildSettingsReport } from "src/ts/settingsReport";
    import { LLMModels } from "src/ts/model/modellist";

</script>

<Button
    className="mt-4"
    onclick={async () => {
        alertPlain(getRequestLogText())
    }}
>
    {language.ShowLog}
</Button>

<Button
    className="mt-4"
    onclick={async () => {
        let mdTable = `| ${language.type} | ${language.value} |\n| --- | --- |\n`
        const s = DBState.db.statics
        for (const key in s) {
            if (isUsageKey(key)) {
                continue
            }
            mdTable += `| ${key} | ${s[key]} |\n`
        }
        mdTable += `\n\n<small>${language.staticsDisclaimer}</small>`
        alertMd(mdTable)
    }}
>
{language.settingsPage.showStatistics}
</Button>

<Button
    className="mt-4"
    onclick={async () => {
        const report = buildSettingsReport(getDatabase(), {
            isBuiltInModel: (id) => LLMModels.some((model) => model.id === id),
            meta: {
                version: appVer,
                isTauri: isTauri,
                isNodeServer: isNodeServer,
                protocol: location.protocol
            }
        })

        const json = JSON.stringify(report, null, 2)
        const saved = await downloadFile('risutanium-settings-report.json', new TextEncoder().encode(json))
        if(!saved){
            return
        }
        copyPlainText(json, (outcome) => {
            alertNormal(outcome.ok
                ? downloadNotice(language.settingsExported, language.settingsReportDownloadStarted)
                : downloadNotice(language.successExport))
        })


    }}
>
{language.settingsPage.exportSettingsBugReport}
</Button>
