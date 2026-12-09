import { Platform } from 'obsidian';

import {
	appleHardwareMarketingName,
	normalizePortalDeviceLabel,
	PORTAL_DEVICE_LABEL_FALLBACK,
	resolvePortalDeviceLabelFromHints,
} from 'src/logic/almostuseful/portal-device-label';
import {
	ALMOSTUSEFUL_CLIENT_ID,
	ALMOSTUSEFUL_DEVICE_STORAGE_SUFFIX,
} from 'src/logic/almostuseful/almostuseful-constants';
import { fetchLocally, saveLocally } from 'src/logic/utils/storage';

/////////
/////////

const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export interface AlmostUsefulDeviceInstall {
	deviceId: string;
	deviceLabel: string;
}

interface NavigatorUserAgentData {
	getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string }>;
}

/**
 * Deterministic OS-derived device id on desktop (survives cleared localStorage
 * and reinstalls), with cached random fallback on mobile/unsupported hosts.
 */
export async function readOrCreateAlmostUsefulDeviceInstall(): Promise<AlmostUsefulDeviceInstall> {
	const existing = fetchLocally(ALMOSTUSEFUL_DEVICE_STORAGE_SUFFIX);
	const deviceLabel = await almostUsefulDeviceLabel();

	const derived = await deriveDesktopDeviceId();
	if (derived) {
		if (existing !== derived) {
			saveLocally(ALMOSTUSEFUL_DEVICE_STORAGE_SUFFIX, derived);
		}
		return { deviceId: derived, deviceLabel };
	}

	if (typeof existing === 'string' && DEVICE_ID_PATTERN.test(existing)) {
		return { deviceId: existing, deviceLabel };
	}
	const deviceId = mintAlmostUsefulDeviceId();
	saveLocally(ALMOSTUSEFUL_DEVICE_STORAGE_SUFFIX, deviceId);
	return { deviceId, deviceLabel };
}

/** Label for the portal Connected Apps row — recomputed each login so detection fixes apply on re-auth. */
export async function almostUsefulDeviceLabel(): Promise<string> {
	if (Platform.isIosApp) {
		return resolvePortalDeviceLabelFromHints({
			formFactor: Platform.isTablet ? 'iPad' : 'iPhone',
		});
	}

	if (Platform.isAndroidApp || Platform.isMobileApp) {
		const modelName = await readClientHintsModel();
		return resolvePortalDeviceLabelFromHints({
			modelName,
			formFactor: Platform.isPhone ? 'Android phone' : 'Android tablet',
		});
	}

	// Computer and Bonjour names often include a person's name. Use the product line.
	if (Platform.isMacOS) {
		const productLine = await readMacProductLine();
		if (productLine) return normalizePortalDeviceLabel(productLine);
		return PORTAL_DEVICE_LABEL_FALLBACK;
	}
	if (Platform.isWin) {
		return resolvePortalDeviceLabelFromHints({ osFamily: 'Windows PC' });
	}
	if (Platform.isLinux) {
		return resolvePortalDeviceLabelFromHints({ osFamily: 'Linux PC' });
	}

	return PORTAL_DEVICE_LABEL_FALLBACK;
}

/**
 * Reads the hardware model from User-Agent Client Hints (Chromium / Android WebView 90+).
 * Returns null when unsupported (e.g. Safari/WebKit) or empty.
 */
async function readClientHintsModel(): Promise<string | null> {
	if (typeof navigator === 'undefined') return null;
	const uaData = (navigator as Navigator & { userAgentData?: NavigatorUserAgentData })
		.userAgentData;
	if (!uaData || typeof uaData.getHighEntropyValues !== 'function') return null;
	try {
		const hints = await uaData.getHighEntropyValues(['model']);
		const model = typeof hints?.model === 'string' ? hints.model.trim() : '';
		return model || null;
	} catch {
		return null;
	}
}

/** Mac product line such as MacBook Pro. Never a hostname. */
async function readMacProductLine(): Promise<string | null> {
	if (!Platform.isDesktop || !Platform.isMacOS) return null;
	const fromIdentifier = await readAppleModelIdentifier();
	if (fromIdentifier) return fromIdentifier;
	return readSystemProfilerModelName();
}

/** `sysctl hw.model` covers Intel-style ids (`MacBookPro18,2`) without a slow profiler call. */
async function readAppleModelIdentifier(): Promise<string | null> {
	const identifier = await readHardwareProbe('/usr/sbin/sysctl', ['-n', 'hw.model'], 1500);
	if (!identifier) return null;
	return appleHardwareMarketingName(identifier);
}

/** Apple silicon ids (`Mac15,3`) need Model Name from system_profiler. */
async function readSystemProfilerModelName(): Promise<string | null> {
	const profile = await readHardwareProbe('/usr/sbin/system_profiler', ['SPHardwareDataType'], 5000);
	if (!profile) return null;
	const modelName = profile.match(/^\s*Model Name:\s*(.+)$/m)?.[1]?.trim() ?? '';
	const productLine = modelName.replace(/\s*\([^)]*\)\s*$/, '').trim();
	if (!productLine) return null;
	return productLine;
}

async function readHardwareProbe(
	file: string,
	args: string[],
	timeout: number,
): Promise<string | null> {
	if (!Platform.isDesktop) return null;
	try {
		const childProcess = await import('child_process');
		const output = childProcess.execFileSync(file, args, { encoding: 'utf8', timeout });
		if (typeof output !== 'string') return null;
		const trimmed = output.trim();
		if (!trimmed) return null;
		return trimmed;
	} catch {
		return null;
	}
}

/**
 * Derives a deterministic SHA-256 hex `device_id` from the desktop OS machine
 * UUID so reinstalls and cleared Obsidian storage reuse the same portal slot.
 * Never sends the raw hardware/OS identifier to the portal.
 */
async function deriveDesktopDeviceId(): Promise<string | null> {
	if (!Platform.isDesktop) return null;

	let platformTag: string | null = null;
	let nativeId: string | null = null;

	if (Platform.isMacOS) {
		platformTag = 'macos';
		nativeId = await readMacPlatformUuid();
	} else if (Platform.isWin) {
		platformTag = 'windows';
		nativeId = await readWindowsMachineGuid();
	} else if (Platform.isLinux) {
		platformTag = 'linux';
		nativeId = await readLinuxMachineId();
	}

	if (!platformTag || !nativeId) return null;
	const seed = `almostuseful:device:v1:${ALMOSTUSEFUL_CLIENT_ID}:${platformTag}:${nativeId}`;
	const digest = await sha256Hex(seed);
	if (!digest || !DEVICE_ID_PATTERN.test(digest)) return null;
	return digest;
}

async function readMacPlatformUuid(): Promise<string | null> {
	const output = await readHardwareProbe(
		'/usr/sbin/ioreg',
		['-rd1', '-c', 'IOPlatformExpertDevice'],
		2000,
	);
	if (!output) return null;
	const match = output.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
	const uuid = match?.[1]?.trim();
	return uuid || null;
}

async function readWindowsMachineGuid(): Promise<string | null> {
	const output = await readHardwareProbe(
		'reg',
		['query', 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
		2000,
	);
	if (!output) return null;
	const match = output.match(/MachineGuid\s+REG_\w+\s+(\S+)/i);
	const guid = match?.[1]?.trim();
	return guid || null;
}

async function readLinuxMachineId(): Promise<string | null> {
	try {
		const fs = await import('fs');
		for (const candidate of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
			try {
				const raw = fs.readFileSync(candidate, 'utf8').trim();
				if (raw) return raw;
			} catch {
				// Try next candidate path.
			}
		}
		return null;
	} catch {
		return null;
	}
}

async function sha256Hex(input: string): Promise<string | null> {
	const subtle = globalThis.crypto?.subtle;
	if (subtle && typeof subtle.digest === 'function') {
		const bytes = new TextEncoder().encode(input);
		const hashBuffer = await subtle.digest('SHA-256', bytes);
		return Array.from(new Uint8Array(hashBuffer), (byte) =>
			byte.toString(16).padStart(2, '0'),
		).join('');
	}
	try {
		const nodeCrypto = await import('crypto');
		return nodeCrypto.createHash('sha256').update(input, 'utf8').digest('hex');
	} catch {
		return null;
	}
}

/** 32 hex characters. Unguessable, and not a constant in source. */
function mintAlmostUsefulDeviceId(): string {
	const bytes = new Uint8Array(16);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
