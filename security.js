"use strict";
// More > Security and standards. Every standard named here was read at its source on the review date; check again before changing a claim.
// Never write that N-Spec "is compliant" or "certified": it has not been audited, and NERC standards bind registered power companies, not apps.
const SECURITY = [
  ["How N-Spec protects your data", [
    "<b>Stays on your device.</b> Inspections, photos and drawings are stored in this browser, or in the Android app if you use that. There is no N-Spec account, server or cloud copy, and no ads or tracking.",
    "<b>Encrypted on this device.</b> Everything you record, plus your name, company and logo, is encrypted with AES-256 before it is saved. The password is optional. With it on, the data can't be opened without it, backups are encrypted too, and N-Spec locks after 15 minutes without use. With it off, the key is kept on the device beside the data, so anyone who can use this browser can open it.",
    "<b>Change history.</b> Each inspection keeps a list of who changed what and when, with the old and new values.",
    "<b>Two outside connections.</b> The app's security policy tells the browser to block connections to anywhere except its own web address, the U.S. National Weather Service and GitHub. The Android app also asks this web address if a newer version is out. GitHub is used only if you turn on sharing, and gets only the inspections you share, encrypted on your device first. The weather lookup sends only a rounded location, about half a mile, with no site name.",
    "<b>Never touches plant equipment.</b> N-Spec has no way to connect to inverters, SCADA, relays or plant networks, and it doesn't ask for equipment passwords.",
    "<b>Encrypted delivery.</b> The app is delivered over HTTPS, and after the first visit it can open with no internet.",
    "<b>Files treated as untrusted.</b> Scripts inside an uploaded PDF are not run, and restored backups are checked before they are used.",
    "<b>Hidden photo details removed.</b> Photos and picture drawings are redrawn when added, which drops hidden data such as the GPS position. The inspection's own location is recorded separately and shows on reports."]],
  ["NERC CIP-003-9: low impact sites", [
    "<b>What it covers.</b> Security controls that registered power companies must have, including for low impact sites. In force since April 1, 2026.",
    "<b>Vendor remote access (Attachment 1, Section 6).</b> The company must be able to see, shut off and watch vendor remote access. N-Spec provides no remote access to a site, so it adds nothing to control here.",
    "<b>Contractor laptops and USB drives (Section 5).</b> The company must review a contractor's device for malware protection before it is connected to a low impact system. N-Spec never needs that connection. Keep the device you inspect with off the plant network. If you must connect it, get the client's approval and review first."]],
  ["NERC CIP-011-3: protecting system information", [
    "<b>What it covers.</b> Companies with high or medium impact systems must identify sensitive information about those systems and protect it in storage, in transit and in use. They must also keep it from being recovered when a device is reused or thrown away.",
    "<b>How N-Spec helps.</b> Information stays on one device instead of a cloud service, and nothing is sent until you export or share it.",
    "<b>What is up to you.</b> Ask the client whether a drawing, photo or note is protected information before you put it in N-Spec. If it is, follow their rules for storage, sharing and disposal."]],
  ["Critical energy infrastructure information (18 CFR 388.113)", [
    "<b>What it covers.</b> The federal definition includes specific engineering or detailed design information about critical infrastructure that relates details about producing or moving energy, could help someone plan an attack, and is exempt from public release. Some plant drawings may qualify.",
    "<b>How N-Spec helps.</b> Drawings you upload, and your markups, stay on your device. They leave only when you export, print, share or back them up.",
    "<b>What is up to you.</b> Follow any marking or non-disclosure agreement on the drawing. Marked-up PDFs, reports and backups made from it need the same care as the original."]],
  ["NIST guidance", [
    "<b>What it covers.</b> SP 800-82 Revision 3 is the U.S. guide to securing industrial control systems. The Cybersecurity Framework 2.0 is a general guide to managing cyber risk. N-Spec uses both as guidance.",
    "<b>How N-Spec lines up.</b> It is kept separate from control systems, collects only what an inspection needs, limits its outside connections, and keeps an error log on the device."]],
  ["What you need to do", [
    "Get the client's permission before using N-Spec for their site, photos or drawings.",
    "Use a device with a screen lock, storage encryption and current updates. Don't use a shared or public computer.",
    "Send reports and drawings only the way the client allows.",
    "For client work, turn on the password under More. Use a strong one that you don't use anywhere else, and don't share it. Save backups, since a forgotten password can't be reset.",
    "Turn off browser sync and cloud photo or file backup for client material unless the client allows it.",
    "When a job is closed, delete what you no longer need. If you lose the device, tell the client right away."]],
  ["Known limits", [
    "N-Spec has <b>not been audited or certified</b> against any standard. It has not been assessed against IEC 62443 or IEEE 1547.3.",
    "PDF reports, exported drawings and spreadsheets are <b>not encrypted</b>, so the client can open them. The Google Sheets export hands the findings to Google; pick another type if a client doesn't allow that.",
    "The change history uses the name entered under More or at the password screen. There are no separate user accounts, so it doesn't prove who someone is. It doesn't record who viewed an inspection, and deleting an inspection deletes its history.",
    "While N-Spec is unlocked, or has no password, its data can be read by anyone using the device and by malware on it. The color theme, error log, record sizes and the ID of the current inspection are not encrypted.",
    "The encryption uses the browser's built-in tools. N-Spec has not been checked for FIPS 140 validation, which some clients require.",
    "Deleting in N-Spec is not a certified data wipe. Delete all data removes everything N-Spec stored in this browser, including the key that unlocks it.",
    "The app is hosted on GitHub Pages, so GitHub can see that a device visited, but not your inspections.",
    ...(location.pathname.length > 1 && !/^\/index\.html$/.test(location.pathname) ? ["This address is shared with the publisher's other apps. Browsers treat apps at one address as the same site, so they are not walled off from each other."] : [])]]
];
const RULES = [
  ["NERC CIP-003-9", "low impact sites", "N-Spec never connects to plant equipment and provides no remote access."],
  ["NERC CIP-011-3", "system information", "Your data is encrypted, stays on this device until you export or share it (shared copies are encrypted before upload), and has a change history. Turn on the password so only you can open it."],
  ["18 CFR 388.113", "critical energy infrastructure information", "Drawings and markups are uploaded only with an inspection you share, encrypted first. Get the owner's approval before sharing protected drawings."],
  ["NIST SP 800-82 Rev. 3", "guidance", "N-Spec is kept separate from control systems, and its outside connections are limited."]
];
const securityPanel = () => `<div class="panel"><div>N-Spec supports these power generation security rules by keeping inspection data on your device and off plant networks.</div><ul class="rules">${RULES.map(([c, n, t]) => `<li><b>${c}</b> (${n}): ${t}</li>`).join("")}</ul><div>These rules apply to the power company, so the client makes the final call. N-Spec has not been audited or certified. Reports and other files you export are not encrypted.</div><details class="std" id="stdMore"><summary>Full details</summary>${SECURITY.map(([t, l]) => `<details class="std"><summary>${t}</summary><ul>${l.map(x => `<li>${x}</li>`).join("")}</ul></details>`).join("")}</details><div class="muted f12">Last reviewed December 25, 2026. General information, not legal advice.</div></div>`;
