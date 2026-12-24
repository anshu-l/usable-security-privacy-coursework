// Every user-facing string lives here (PRD 6 copy rules), so the S2 A/B
// winners drop in without code changes. Rules enforced by __tests__/copy.test.ts:
//  * "fake", "authentic", "real", "genuine" only inside a negated
//    "does NOT mean" line or the Welcome scope line;
//  * never "Verified creator" or "Created by";
//  * every non-green state has a doesNotMean line.

export type StateKey = 1 | 2 | 3 | 4 | 5;

export interface StateCopy {
  /** Short word for screen readers before the headline, e.g. "Result". */
  a11yPrefix: string;
  headline: (name: string) => string;
  meaning: (name: string, date: string) => string;
  doesNotMean: string;
  nextSteps: (name: string) => string[];
}

const NAME_SUFFIX = 'Name chosen by the creator · email confirmed';

export const copy = {
  appName: 'PixelProof',

  creator: {
    nameSuffix: NAME_SUFFIX,
    hiddenName: 'A PixelProof creator (name hidden)',
    code: (code: string) => `Creator code ${code}`,
    protectedBy: (name: string) => `Protected by ${name}`,
    protectedOn: (date: string) => `Protected on ${date}`,
    sealedOn: (date: string) => `Sealed on ${date}`,
  },

  badges: {
    onPhone: 'On this phone · not uploaded',
    welcome: 'No internet needed · photos stay on this phone',
    savedRecord: 'Using a saved record',
  },

  states: {
    1: {
      a11yPrefix: 'Result',
      headline: () => 'Verified original',
      meaning: (name: string, date: string) => `This is exactly the file ${name} protected on ${date}.`,
      doesNotMean: 'It does not tell you whether the scene itself is real or staged.',
      nextSteps: () => [
        'Keep or forward this file as it is to keep this result.',
        'If the place or time matters, ask the creator directly.',
      ],
    },
    2: {
      a11yPrefix: 'Result',
      headline: (name: string) => `From ${name} – file changed`,
      meaning: (name: string) =>
        `The hidden mark points to ${name}'s record. The file was resized or re-compressed since, for example by WhatsApp. It looks the same overall, but small edits can't be ruled out.`,
      doesNotMean: 'This does not mean the photo is fake.',
      nextSteps: (name: string) => [
        `If small details matter, ask ${name} for the original file, sent as a document.`,
        'Tap "What changed?" to see the size and quality differences.',
      ],
    },
    3: {
      a11yPrefix: 'Result',
      headline: () => 'Exact match – proof file',
      meaning: (name: string) => `The proof file confirms this is exactly the file ${name} sealed. The hidden mark could not be read.`,
      doesNotMean: 'This does not mean the photo is fake or edited.',
      nextSteps: () => [
        'Keep the proof file together with this photo.',
        'A copy that is resized or re-sent will no longer match the proof file.',
      ],
    },
    4: {
      a11yPrefix: 'Result',
      headline: () => 'No protection found',
      meaning: () =>
        'We found nothing to compare this photo with. It was not protected with PixelProof, or the mark was lost (screenshots and crops often lose it).',
      doesNotMean: 'This does NOT mean the photo is fake or made by AI.',
      nextSteps: () => [
        'Ask the person who sent it where the photo came from.',
        'If you expected a protected photo, ask for the file sent as a document, not as a photo.',
      ],
    },
    5: {
      a11yPrefix: 'Result',
      headline: () => "Mark found – content doesn't match",
      meaning: (name: string) => `This photo carries ${name}'s mark, but it looks different from what they protected.`,
      doesNotMean: 'It does not prove who made this version, and it does not mean "fake".',
      nextSteps: (name: string) => [
        `Ask ${name} whether this version came from them.`,
        'Treat this copy with care until you know more.',
      ],
    },
  } satisfies Record<StateKey, StateCopy>,

  /** A/B alternatives for the state 2 headline (config STATE2_HEADLINE_VARIANT). */
  state2Headline: {
    file_changed: (name: string) => `From ${name} – file changed`,
    quality_changed: (name: string) => `From ${name} – quality changed`,
  },

  stateIconLabel: {
    1: 'Check mark',
    2: 'Information',
    3: 'Document',
    4: 'Question mark',
    5: 'Alert',
  } satisfies Record<StateKey, string>,

  notes: {
    using_saved_record: 'Using a saved record – the creator directory could not be reached just now.',
    record_failed_check: 'Technical note: the record failed its check on this phone.',
    record_id_mismatch: 'Technical note: the directory returned a record for a different Photo ID.',
    key_not_valid_at_time: 'Technical note: the signing key was not valid when the record arrived.',
    record_not_found: 'The mark points to a record that is not in the directory (it may have been unpublished).',
    record_has_no_fingerprint: 'The record has no visual fingerprint to compare with.',
    proof_for_different_file: 'The proof file is for a different file.',
    proof_failed_check: 'The proof file failed its check on this phone.',
    proof_key_replaced:
      'The creator has replaced their signing key since, so this proof file can no longer be trusted on its own. This does NOT mean the photo was changed.',
    proof_key_not_found: 'The proof file names a key the directory does not know.',
    directory_unreachable: "Couldn't reach the creator directory.",
  },

  evidence: {
    mark: { label: 'Hidden mark', pass: 'Found and read', fail: 'Not found', skip: 'Not checked' },
    record: { label: 'Creator directory record', pass: 'Found', fail: 'Not found', skip: 'Not needed' },
    seal: { label: 'Seal (signature)', pass: 'Checked on this phone', fail: 'Did not check out', skip: 'Not checked' },
    key: { label: 'Creator key', pass: 'Valid when the photo was protected', fail: 'Not valid at that time', skip: 'Not checked' },
    same_file: { label: 'Same file', pass: 'Byte-for-byte identical', fail: 'The file is different', skip: 'Not checked' },
    looks_same: { label: 'Looks the same overall', pass: 'Yes', fail: 'No', skip: 'Not checked' },
    shape: { label: 'Same shape (aspect ratio)', pass: 'Yes', fail: 'No', skip: 'Not checked' },
    proof: { label: 'Proof file', pass: 'Checks out', fail: 'Does not match', skip: 'None supplied' },
  },

  sheets: {
    unreachable: {
      title: "Can't reach the creator directory",
      body: 'This phone could not reach the PixelProof directory, so we cannot say who protected this photo. This is not a result about the photo.',
      hint: 'Check that you are on the same Wi-Fi as the directory, then try again.',
      retry: 'Try again',
      close: 'Close',
    },
    hardToProtect: {
      title: 'Photo is hard to protect',
      body: 'We could not hide a mark that survives sharing without visibly changing this photo.',
      reasons: {
        'too-small': 'The photo is too small. Use a photo at least 512 pixels on its short side.',
        'not-detectable': 'The mark did not survive our sharing test.',
        'quality-floor': 'Hiding the mark would change how the photo looks.',
      },
      sealOnly: 'Seal without hidden mark',
      sealOnlyHint: 'People can then check it only with the proof file, and only if the file is not changed.',
      choose: 'Choose another photo',
    },
    keyUnavailable: {
      title: 'Signing key unavailable',
      body: 'We could not unlock your signing key on this phone.',
      cancelled: 'The unlock was cancelled. Nothing was sent.',
      missing: 'This phone has no signing key. If you set up PixelProof on another phone, recover your account here.',
      backgrounded: 'The app went to the background, so the key was locked again. Nothing was sent.',
      failed: 'The unlock did not work.',
      no_screen_lock: 'Set a screen lock first.',
      retry: 'Try again',
      recover: 'Recover with my email',
      close: 'Close',
    },
    noScreenLock: {
      title: 'Set a screen lock first',
      body: 'Your signing key is locked by your fingerprint, face or phone PIN. Without a screen lock anyone holding your phone could protect photos in your name.',
      openSettings: 'Open Settings',
      retry: "I've set one",
    },
    existingMark: {
      otherTitle: 'This photo is already protected by someone else',
      otherBody: (name: string) => `It carries a mark that points to ${name}. You cannot protect it again.`,
      ownTitle: 'You already protected this photo',
      ownBody: 'You can protect it again; the new copy gets its own Photo ID.',
      continue: 'Protect again',
      cancel: 'Choose another photo',
    },
    error: {
      title: 'Something went wrong',
      retry: 'Try again',
      close: 'Close',
    },
  },

  errors: {
    otp_invalid: 'That code did not work. Check it, or ask for a new one.',
    otp_locked: 'Too many tries. Please wait 15 minutes and try again.',
    rate_limited: 'Too many requests. Please wait a little and try again.',
    invalid_token: 'This step took too long. Please start again with your email.',
    mail_unavailable: 'We could not send the email right now. Please try again in a minute.',
    validation_error: 'Something in the request was not accepted.',
    key_revoked: 'This key was replaced or the account was deleted.',
    already_protected: 'A very similar photo is already protected by someone else.',
    hash_exists: 'This exact file is already protected.',
    network: "Couldn't reach the creator directory.",
    generic: 'Something went wrong. Please try again.',
    unsupportedImage: 'This file could not be opened as a photo. Try a JPEG or PNG.',
  },

  welcome: {
    title: 'PixelProof',
    tagline: 'Who protected this photo, and has it changed?',
    scopeLine: 'PixelProof does not detect AI and does not label photos fake.',
    protectTitle: 'Protect my photos',
    protectBody: 'Add an invisible mark and your seal before you share.',
    checkTitle: 'Check a photo',
    checkBody: 'See who protected a photo and whether the file changed.',
    logoLabel: 'PixelProof logo',
  },

  email: {
    title: 'Your institute email',
    body: (domain: string) => `We email a 6-digit code to your @${domain} address to confirm it.`,
    privacy: 'Your email is never shown to people who check your photos.',
    label: 'Email address',
    placeholder: (domain: string) => `name@${domain}`,
    invalid: (domain: string) => `Enter your @${domain} email address.`,
    send: 'Send code',
  },

  code: {
    title: 'Enter the code',
    body: (masked: string) => `We sent a 6-digit code to ${masked}. It works for 10 minutes.`,
    label: 'Six-digit code',
    verify: 'Continue',
    resend: 'Send a new code',
    resendIn: (s: number) => `Send a new code in ${s} s`,
    wrongEmail: 'Change email',
  },

  setup: {
    title: "You're set up",
    creating: 'Creating your signing key on this phone…',
    registering: 'Sending your public key to the directory…',
    body: 'Your signing key was made on this phone and stays here. Only the public key, which lets others check your seal, goes to the directory.',
    boundaryPhone: 'Stays on this phone',
    boundaryPhoneItems: ['Your photos', 'Your private signing key', 'Location and camera details'],
    boundaryServer: 'Goes to the directory',
    boundaryServerItems: ['Your public key', 'Each photo’s record: Photo ID, file fingerprints, size, time, seal'],
    unlockReason: 'Create your PixelProof signing key',
    continue: 'Continue',
    retry: 'Try again',
    recoveredTitle: 'Welcome back',
    recoveredBody: 'Your new key replaced the old one. Photos you protected before stay valid.',
    appLockNote: 'Your phone has no strong fingerprint or face unlock, so the key is protected by the app lock with your phone PIN.',
  },

  name: {
    title: 'How you appear',
    body: `People who check your photos see this next to "${NAME_SUFFIX}".`,
    asTyped: 'People will see this name as you typed it.',
    optName: 'Your name',
    optPseudonym: 'A pseudonym',
    optHidden: 'Hidden',
    hiddenPreview: 'Shown as "A PixelProof creator (name hidden)".',
    label: 'Name to show',
    invalid: 'Use 1 to 40 characters.',
    invalidInvisible: "Names can't include invisible or emoji-joining characters.",
    save: 'Save',
    unlockReason: 'Change how you appear',
  },

  home: {
    title: 'PixelProof',
    protect: 'Protect a photo',
    check: 'Check a photo',
    profile: 'Profile and privacy',
    myPhotos: 'My protected photos',
    empty: 'Photos you protect will appear here. They stay on this phone.',
    restored: 'Restored from the directory · photo not on this phone',
    unpublished: 'Unpublished',
    sealOnly: 'Sealed without hidden mark',
  },

  protect: {
    chooseTitle: 'Choose a photo to protect',
    chooseBody: 'Pick the original photo. We work on it here; it is never uploaded.',
    pickFile: 'Choose from files',
    pickGallery: 'Choose from gallery',
    screenshotWarn: 'This looks like a screenshot. You can still protect it, but marks in screenshots are easy to lose.',
    checkingMark: 'Looking for an existing mark…',
    readyTitle: 'Ready to protect',
    consequences: [
      'An invisible mark with a random Photo ID is added to a new copy.',
      'The copy is sealed with your key, and its record goes to the directory.',
      'Anyone who gets the copy can see it was protected by you.',
    ],
    noRecipient: 'You do not need to choose who will receive it.',
    metaTitle: 'Found in this file',
    metaLocation: 'Location',
    metaDevice: 'Camera or phone model',
    metaNone: 'No location or device details found.',
    metaAndroidRemoved: 'Location already removed by Android.',
    metaToggle: 'Remove location and device info',
    metaToggleNote: 'Always on in this version: the protected copy never carries location or device details.',
    protectButton: 'Protect this photo',
    progressTitle: 'Protecting',
    stages: {
      prepare: 'Preparing the photo',
      embed: 'Adding the hidden mark',
      encode: 'Saving a high-quality copy',
      'verify-exact': 'Checking the mark can be read',
      'verify-whatsapp': 'Testing a WhatsApp-like copy',
      seal: 'Sealing with your key',
      send: 'Sending the record to the directory',
      done: 'Done',
    },
    round: (n: number) => `Try ${n}`,
    unlockReason: 'Seal this photo with your key',
    doneTitle: 'Protected',
    doneBody: 'Share this copy. People can check it with PixelProof on their own phone.',
    share: 'Share photo',
    saveGallery: 'Save to gallery',
    saved: 'Saved to your gallery.',
    advanced: 'Advanced',
    exportProof: 'Export proof file',
    exportProofHint: 'A proof file lets someone confirm this exact file even if the hidden mark cannot be read.',
    home: 'Back to home',
  },

  check: {
    chooseTitle: 'Check a photo',
    chooseBody: 'Pick the photo exactly as you received it. It is checked on this phone and never uploaded.',
    pickPhoto: 'Choose photo',
    proofToggle: 'I also have a proof file (optional)',
    pickProof: 'Choose proof file',
    proofChosen: (name: string) => `Proof file: ${name}`,
    proofInvalid: 'That file is not a PixelProof proof file.',
    progressTitle: 'Checking',
    steps: {
      open: 'Opening the photo',
      mark: 'Looking for the hidden mark',
      record: 'Finding the record',
      compare: 'Comparing with the record',
      seal: 'Checking the seal',
    },
    why: 'Why this result?',
    changed: 'What changed?',
    another: 'Check another photo',
    home: 'Back to home',
  },

  why: {
    title: 'Why this result?',
    technicalToggle: 'Technical details',
    photoId: 'Photo ID',
    ber: 'Bit error rate',
    rung: 'Strength step',
    scheme: 'Mark scheme',
    dhash: (d: number) => `${d} of 64 bits differ`,
    dhashLabel: 'Visual fingerprint (dHash)',
    receivedHash: 'SHA-256 of this file',
    recordHash: 'SHA-256 in the record',
    glossaryTitle: 'Words used here',
    glossary: [
      ['Hidden mark', 'An invisible pattern that carries a random Photo ID.'],
      ['Seal', 'A digital signature made with the creator’s key on their phone.'],
      ['Creator directory', 'The PixelProof server that lists public keys and photo records. It never sees photos.'],
      ['Visual fingerprint', 'A tiny summary of how the photo looks, used to spot big changes.'],
    ] as [string, string][],
  },

  changed: {
    title: 'What changed?',
    size: 'Size',
    sizeValue: (rw: number, rh: number, w: number, h: number) => `Protected: ${rw} × ${rh} · This file: ${w} × ${h}`,
    sizeSame: 'Same size as protected',
    quality: 'Estimated JPEG quality',
    qualityValue: (q: number | null) => (q === null ? 'Not a JPEG' : `About ${q} (protected copies are saved at 92)`),
    format: 'Format',
    formatValue: (f: string) => (f === 'jpeg' ? 'JPEG (same as protected)' : `${f.toUpperCase()} (protected copies are JPEG)`),
    metadata: 'Extra details in the file',
    metadataYes: 'Present (added after protection)',
    metadataNo: 'None',
    limit: "This version can't show where small edits are.",
    noRecord: 'There is no record to compare with.',
  },

  profile: {
    title: 'Profile and privacy',
    shownAs: 'Shown to people as',
    creatorCode: 'Your creator code',
    creatorCodeHint: 'People who check your photos see this code. It stays the same if you replace your key.',
    email: (hint: string) => `Email ${hint}`,
    keyStatus: 'Signing key',
    keyProtectedKeystore: 'Key protected by fingerprint, face or PIN',
    keyProtectedApp: 'Key protected by app lock',
    keyActive: 'Active',
    keyRevoked: 'Replaced',
    clockNote: "Your phone's clock is more than 10 minutes off. PixelProof corrects for it.",
    editName: 'Change how you appear',
    refresh: 'Refresh from directory',
    refreshReason: 'Load your profile',
    replaceKey: 'Replace key',
    replaceKeyBody: 'Makes a new key and retires the old one. Photos you protected before stay valid. You will be asked to unlock twice: once to use the old key and once to store the new one.',
    replaceKeyReason: 'Replace your signing key',
    unpublish: 'Unpublish',
    unpublishBody: 'Checks of this photo will show "No protection found". This cannot be undone.',
    unpublishReason: 'Unpublish this photo',
    restore: 'Restore my list',
    restoreBody: 'Rebuilds "My protected photos" from the directory. The photos themselves are not restored.',
    restoreReason: 'Restore your list of protected photos',
    restored: (n: number) => `${n} photos restored to your list.`,
    deleteAccount: 'Delete account',
    deleteBody: 'Unpublishes all your photos, retires your key and removes your name and email from the directory.',
    deleteReason: 'Delete your PixelProof account',
    confirm: 'Confirm',
    cancel: 'Cancel',
    selfTest: 'Developer self-test',
  },

  common: {
    back: 'Back',
    continue: 'Continue',
    cancel: 'Cancel',
    close: 'Close',
    loading: 'Working…',
  },
};

export function creatorDisplayName(c: { displayMode: 'named' | 'hidden'; displayName: string | null } | null): string {
  if (!c || c.displayMode === 'hidden' || !c.displayName) return copy.creator.hiddenName;
  return c.displayName;
}
