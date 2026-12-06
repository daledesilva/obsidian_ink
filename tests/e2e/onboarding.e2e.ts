import { browser, expect } from "@wdio/globals";
import { obsidianPage } from "wdio-obsidian-service";

describe("Onboarding", function () {
  before(async function () {
    await browser.reloadObsidian({ vault: "qa-test-vault" });
    await browser.waitUntil(
      async () =>
        await browser.executeObsidian(
          ({ app }) => !!app.plugins.plugins["ink"]
        ),
      { timeout: 15000 }
    );
  });

  it("completes onboarding flow and updates settings flags", async function () {
    // Reset onboarding state and reload plugin so the welcome notice appears.
    // (reloadObsidian may reuse a vault copy with persisted plugin data)
    await browser.executeObsidian(async ({ app }) => {
      const plugin = app.plugins.plugins["ink"];
      if (plugin?.settings?.onboardingTips?.welcomeTipRead) {
        plugin.settings.onboardingTips.welcomeTipRead = false;
        plugin.settings.onboardingTips.lastVersionTipRead = "";
        await plugin.saveSettings();
      }
    });
    await obsidianPage.disablePlugin("ink");
    await obsidianPage.enablePlugin("ink");
    await browser.waitUntil(
      async () =>
        await browser.executeObsidian(
          ({ app }) => !!app.plugins.plugins["ink"]
        ),
      { timeout: 5000 }
    );

    const clickNoticeButton = async (
      selector: string,
      expectedLabel?: string,
      timeout = 5000
    ) => {
      await browser.waitUntil(
        async () =>
          browser.execute((sel, label) => {
            const notices = [...document.querySelectorAll(".ddc_ink_notice:not(.ddc_ink_notice--hiding)")];
            return notices.some((notice) => {
              if (notice.classList.contains("is-paging-out")) return false;
              const btn = notice.querySelector(sel);
              if (!(btn instanceof HTMLElement)) return false;
              if (label && btn.textContent?.trim() !== label) return false;
              return true;
            });
          }, selector, expectedLabel ?? null),
        { timeout, interval: 50 },
      );
      await browser.execute((sel, label) => {
        const notices = [...document.querySelectorAll(".ddc_ink_notice:not(.ddc_ink_notice--hiding)")];
        for (const notice of notices) {
          const btn = notice.querySelector(sel);
          if (btn instanceof HTMLElement && (!label || btn.textContent?.trim() === label)) {
            btn.click();
            return;
          }
        }
      }, selector, expectedLabel ?? null);
      // Let paged-notice fade transition finish before looking for the next page's CTA.
      await browser.pause(350);
    };

    // Footer Continue only. The account page also has a Link account primary in the body.
    await clickNoticeButton(".ddc_ink_notice-cta-bar .ddc_ink_primary-btn", "Read now", 15000);
    await clickNoticeButton(".ddc_ink_notice-cta-bar .ddc_ink_primary-btn", "Continue");
    await clickNoticeButton(".ddc_ink_notice-cta-bar .ddc_ink_primary-btn", "Continue");
    await clickNoticeButton(".ddc_ink_notice-cta-bar .ddc_ink_primary-btn", "Continue");
    await clickNoticeButton(".ddc_ink_notice-cta-bar .ddc_ink_primary-btn", "Continue");
    await clickNoticeButton(".ddc_ink_notice-cta-bar .ddc_ink_tertiary-btn", "Dismiss");

    const { welcomeTipRead, lastVersionTipRead, expectedVersion } =
      await browser.executeObsidian(({ app }) => {
        const plugin = app.plugins.plugins["ink"];
        if (!plugin) {
          return {
            welcomeTipRead: false,
            lastVersionTipRead: "",
            expectedVersion: "",
          };
        }
        return {
          welcomeTipRead: plugin.settings.onboardingTips.welcomeTipRead,
          lastVersionTipRead: plugin.settings.onboardingTips.lastVersionTipRead,
          expectedVersion: plugin.manifest.version,
        };
      });

    expect(welcomeTipRead).toBe(true);
    expect(lastVersionTipRead).toBe(expectedVersion);
  });
});
