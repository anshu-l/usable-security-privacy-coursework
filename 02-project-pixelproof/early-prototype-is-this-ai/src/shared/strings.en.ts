/**
 * ALL user-facing text (SPEC §4.2 rule 8, §11).
 *
 * - Change wording here, never in page code. A Hindi file can later mirror this shape.
 * - {name} placeholders are filled with fill() from ./format.ts.
 * - tests/security/wording.test.ts scans every string here (and the HTML shells) for banned
 *   words: real, fake, authentic, verified, safe, guaranteed, 100%, upload. A few reviewed
 *   sentences are exceptions, listed by exact text in that test: editing one of them makes
 *   the test fail until the new text is reviewed again.
 * - The `lab` section is for researchers and may use "real" as the name of a dataset
 *   label (the real/ folder); all other banned words still apply there.
 */
import type { ErrorCode } from './errors';

export const STRINGS = {
  app: {
    name: 'Is This AI?',
    badge: 'Runs in your browser. Your image never leaves this device.',
    howLink: 'How this works',
    beingBuilt: 'This part of the checker is still being built.',
  },

  intro: {
    heading: 'Before you start',
    lines: [
      'This tool looks for signs that an image was made by AI.',
      "It can't give a definite answer. Treat the result as one clue, not proof.",
      'Your image is checked inside this browser. It never leaves this device.',
    ],
    dismiss: 'Got it',
  },

  check: {
    heading: 'Check an image',
    primaryButton: 'Check an image',
    fileInputLabel: 'Choose an image to check',
    dropHint: 'or drag an image here, or paste it',
    dropActive: 'Drop the image to check it',
    formats: 'Works with JPEG, PNG and WebP images.',
    preparing: 'Getting the checker ready… {percent}% (first time only; this can take a minute)',
    preparingWithImage:
      'Getting the checker ready… {percent}% (first time only; this can take a minute). Your image will be checked as soon as it is ready.',
    ready: 'The checker is ready.',
    checking: 'Checking…',
    resultAnnouncement: 'Result: {headline}',
    thumbnailAlt: 'The image you chose',
    copyFailed: "Couldn't copy automatically. Please select the text and copy it yourself.",
    details: {
      scoresHeading: 'Detector scores',
      modelScore: '{name}: detector score {score}',
      viewScores: 'Original image {first}, slightly altered copy {second}',
      decisionHeading: 'How the answer was decided',
      decisionRule:
        'Signs of AI found at an average score of {high} or more. No signs of AI found at {low} or less. Anything in between is "Can\'t tell". The two detectors must also agree to within {modelSpread}, and each must give a similar score for the altered copy (within {viewSpread}).',
      averageScore: 'Average score: {mean}',
      settingsVersion: 'Settings version {version}',
      qualityHeading: 'Image quality',
      qualityNormal: 'No quality problems found.',
      jpegQuality: 'Estimated JPEG quality: {quality} out of 100.',
      metadataHeading: 'Hidden information (metadata)',
      metadataFound: '{source}: {value}',
      timingHeading: 'Timing',
      timing: 'Checked in {seconds} seconds.',
    },
    checkAnother: 'Check another image',
    copySummary: 'Copy result summary',
    copied: 'Result summary copied.',
    seeDetails: 'See details',
    whyHeading: 'Why',
    nextStepsHeading: 'What you can do',
    detectorScore: 'detector score {score}',
    scoreNote: 'Scores are not exact probabilities.',
    footer:
      'Checked in your browser only. Nothing was uploaded. Checker version {version} · updated {date} · This result is not proof.',
    footerError: 'Nothing was sent anywhere. Checker version {version} · updated {date}.',
  },

  verdicts: {
    SIGNS: {
      headline: 'Signs of AI found',
      subtext: 'Our checks found signs that this image may have been made by AI. This is not proof.',
    },
    CANT_TELL: {
      headline: "Can't tell",
      subtext: "We couldn't find reliable signs either way.",
    },
    NO_SIGNS: {
      headline: 'No signs of AI found',
      subtext:
        "This doesn't prove the image is real. Newer AI tools, and photos only partly changed with AI (like a new hair colour), can go undetected.",
    },
    ERROR: {
      headline: "Couldn't check this image",
      subtext: 'Please try a different image.',
    },
  },

  reasons: {
    modelsDisagree: 'The checks disagree with each other.',
    unstable:
      "The result changed when the image was slightly altered, so it isn't stable enough to trust.",
    noClearSigns: 'The checks found no clear signs either way.',
    claimContradicted:
      'The file contains a label saying it was made by AI, but such labels can be added by anyone, and our image checks disagree.',
    claimAlsoPresent: 'The file also contains a label saying it was made by AI (unverified).',
    claimUnconfirmed:
      "The file contains a label saying it was made by AI, but such labels can be added by anyone, so we can't rely on it.",
    detectorsSigns: 'The image checks found patterns often seen in AI-made images.',
    detectorsNoSigns: 'The image checks found no patterns typical of AI-made images.',
    reducedReliability: 'Because of the image quality, the checks needed stronger signs than usual before giving an answer.',
    noValidScores: "The image checks didn't produce a usable result.",
    credentialsMadeWithAi:
      'The file carries Content Credentials, digitally signed by {signer}, saying it was made with {tool}. We checked the signature and that the image has not been changed since.',
    credentialsEditedWithAi:
      'The file carries Content Credentials, digitally signed by {signer}, saying it was edited with {tool}. We checked the signature and that the image has not been changed since.',
    credentialsOnly: "The image checks on their own weren't sure; this answer is based on the Content Credentials.",
    unknownSigner: 'a trusted signer',
    unknownTool: 'an AI tool',
  },

  /** Metadata findings (SPEC §7.2). Raw values are shown separately, in Details, as text. */
  metadata: {
    aiClaim:
      "The file contains a label saying it was made with AI. Labels like this can be added or removed by anyone, so it isn't proof.",
    contentCredentials:
      "The file seems to contain Content Credentials (a signed record of how it was made), but they couldn't be read.",
    credentialsTrusted:
      'The file contains Content Credentials (a signed record of how it was made). The signer is on the official list of trusted signers, and the image has not been changed since it was signed.',
    credentialsUntrusted:
      "The file contains Content Credentials, but the signer isn't on the official list of trusted signers, so we can't rely on them.",
    credentialsInvalid:
      "The file contains Content Credentials, but they don't match the image. It may have been changed after it was signed, so we can't rely on them.",
    camera: "The file contains camera information. This can be added by anyone; it's not evidence the photo is real.",
    noMetadata:
      'The file has no hidden information (metadata). This is normal for images shared through apps like WhatsApp; it proves nothing either way.',
    unreadable: "We couldn't read all of the file's hidden information.",
    sources: {
      exif_software: 'Program name',
      exif_description: 'Image description',
      exif_user_comment: 'Comment',
      xmp_digital_source_type: 'IPTC digital source type',
      xmp_creator_tool: 'Creator tool',
      png_text: 'Image-generator settings',
      c2pa_marker: 'Content Credentials marker',
      c2pa_digital_source_type: 'Label inside Content Credentials (not checked)',
      exif_camera: 'Camera make and model',
      none: '',
    },
  },

  /** Image-quality flags (SPEC §7.3). */
  quality: {
    too_small: 'The image is small (under 256 pixels on its shorter side), so the checks are less reliable.',
    heavily_compressed:
      'The image is heavily compressed (for example by a messaging app), so the checks are less reliable.',
    likely_screenshot: 'This looks like a screenshot, so the checks are less reliable.',
  },

  /** The "How this works" section of the Check page (SPEC §8.1). */
  howItWorks: {
    heading: 'How this works',
    intro: 'The checker looks at your image in three ways. None of them can give a definite answer on its own.',
    layers: [
      {
        title: 'Two AI-image detectors',
        text: 'Two different computer models, trained on many AI-made images and camera photos, each give the image a score. We also check a slightly altered copy of your image: if the answer changes a lot, we say "Can\'t tell" instead of guessing.',
      },
      {
        title: 'Hidden information in the file',
        text: 'Some files carry labels saying which program made them. Anyone can add or remove these labels, so they can only make the checker more careful, never more certain.',
      },
      {
        title: 'Image quality',
        text: 'Small, heavily compressed or screenshotted images are harder to judge, so the checker needs stronger signs before giving an answer.',
      },
    ],
    limitsHeading: "What it can't do",
    limits: [
      "It isn't built to stop someone who deliberately changes an image to fool it.",
      'New AI tools may be missed.',
      'Photos that were only partly changed with AI, and digital art, are outside what it checks.',
      'Heavily compressed images and screenshots give less reliable results.',
      "A result is one clue, not proof. It can't tell you whether what the image shows actually happened.",
    ],
    privacyHeading: 'Your privacy',
    privacy: [
      'Your image is checked inside this browser, on this device. It is never sent anywhere: the page is not allowed to connect to any other website.',
      'Nothing about your image is saved. When you leave or close the page, it is gone.',
      'Try it: once the checker is ready, turn off your Wi-Fi and check an image. It still works.',
    ],
    modelsHeading: 'The detectors we use',
    modelLine: '{name}, from {repo} (licence: {license})',
    noModels: 'No detectors are installed.',
  },

  /** Plain-text summary written by "Copy result summary" (SPEC §8.1). */
  summary: {
    title: 'Is This AI? result: {headline}',
    why: 'Why:',
    nextSteps: 'What you can do:',
    caveat: 'This result is not proof. It was checked in the browser only; nothing was sent anywhere.',
    versions: 'Checked on {date}. Checker version {version}, settings {thresholds}, detectors {models}.',
  },

  nextSteps: [
    'Ask the person who sent it where it came from.',
    'Look for the original post or a news report about it.',
    "Don't forward it as fact until you know more.",
  ],

  errors: {
    unsupported_format: "This file type isn't supported. Please choose a JPEG, PNG or WebP image.",
    heic: "This looks like an iPhone photo (HEIC), which isn't supported. On an iPhone, open Settings → Camera → Formats and choose Most Compatible, or export the photo as JPEG.",
    too_large: 'This file is too big (over 25 MB). Please choose a smaller image.',
    empty_file: 'This file is empty.',
    dimensions_too_large:
      'This image is too large for the checker to open (over 12,000 pixels on a side, or over 40 million pixels in total).',
    dimensions_missing: "This image file seems to be damaged, so it can't be checked.",
    decode_failed: "This image couldn't be opened. It may be damaged or in an unusual format.",
    decode_timeout: 'Opening this image took too long, so the check was stopped.',
    model_integrity: "The checker's files look damaged or changed. Please reinstall.",
    model_load_failed: "The checker couldn't get ready. Please reload the page and try again.",
    worker_crashed: 'Something went wrong while checking. Please reload the page and try again.',
    busy: 'Please wait for the current check to finish.',
    no_image_in_paste: 'No image was found in what you pasted.',
    one_at_a_time: 'Please choose one image at a time.',
    internal: 'Something went wrong. Please try again.',
  } satisfies Record<ErrorCode, string>,

  study: {
    title: 'Study session',
  },

  lab: {
    title: 'Researcher tools',
    notice:
      "Researcher tools. Not access-controlled, by design: there's no server and no secret data. Anyone with the code can open this page.",
    tabs: {
      diagnostics: 'Diagnostics',
      evaluate: 'Evaluate',
      variants: 'Make variants',
      study: 'Study manager',
    },
    diagnostics: {
      runtimeHeading: 'Runtime',
      ortVersion: 'onnxruntime-web version',
      isolated: 'Cross-origin isolated (needed for threads)',
      threads: 'Threads',
      backend: 'Execution provider',
      wasmPath: 'Runtime files',
      trustedTypes: 'Trusted Types supported',
      notYetKnown: 'known after the self-test or model load',
      yes: 'yes',
      no: 'no',

      selftestHeading: 'Runtime self-test',
      selftestIntro:
        'Runs a tiny built-in model to check that the runtime works in this browser, separately from the detector models.',
      selftestButton: 'Run self-test',
      selftestRunning: 'Running self-test…',
      selftestPass: 'Passed: logits {actual} (expected {expected}) in {ms} ms.',
      selftestFail: 'Failed: logits {actual} (expected {expected}).',
      selftestError: 'The self-test could not run: {message}',

      modelsHeading: 'Models',
      noModels:
        'No detector models are installed yet. Run the Colab notebook (colab/convert_models.ipynb) and place its files as described in docs/MODELS.md.',
      loadButton: 'Load and verify models',
      loading: 'Loading {model}: {loaded} of {total} MB',
      loadDone: 'Model loading finished.',
      colModel: 'Model',
      colVariant: 'Variant',
      colSize: 'Size',
      colExpectedHash: 'Expected SHA-256',
      colActualHash: 'Actual SHA-256',
      colStatus: 'Status',
      colLoadTime: 'Load time',
      statusOk: 'OK, hash matches',
      statusIntegrity: 'REFUSED: file damaged or changed (hash mismatch)',
      statusFailed: 'Failed to load',
      notLoaded: 'not loaded',

      parityHeading: 'Fixture parity test',
      parityIntro:
        'Checks that this browser gives the same scores as Python on the 8 test images from the Colab notebook (allowed difference: {tolerance}).',
      noFixtures:
        'Test images are not installed (tests/fixtures/models/ is empty). They come in the zip from the Colab notebook.',
      parityButton: 'Run parity test',
      parityNeedsModels: 'Load the models first.',
      parityRunning: 'Checking test image {index} of {count}…',
      parityModelPass: '{model}: PASS (largest difference {delta})',
      parityModelFail: '{model}: FAIL (largest difference {delta})',
      parityMissingModel: '{model}: no expected scores for this model in expected.json',
      parityRevisionMismatch:
        '{model}: expected.json was made from a different model version than models.json. Re-run the notebook.',
      colFixture: 'Test image',
      colExpected: 'Python score',
      colBrowser: 'Browser score',
      colDelta: 'Difference',
      colResult: 'Result',
      pass: 'pass',
      fail: 'FAIL',

      timingHeading: 'Timing benchmark',
      timingIntro: 'Runs {runs} full checks ({views} views per model, all models) on one test image and reports the time per check.',
      timingButton: 'Run timing benchmark',
      timingRunning: 'Timing run {index} of {runs}…',
      timingResult: 'Average {avg} ms per check (fastest {min} ms, slowest {max} ms) over {runs} runs.',
      timingNeeds: 'Needs loaded models and installed test images.',

      intakePass:
        'Intake self-test passed: a {width}×{height} test image was checked, opened and resized to {outWidth}×{outHeight} in {ms} ms.',
      intakeFail: 'Intake self-test failed: {message}',

      pipelineHeading: 'Check one image (full pipeline)',
      pipelineIntro:
        'Runs the complete check on an image you choose and shows the full result record. Nothing is stored.',
      pipelineChoose: 'Choose an image to check',
      pipelineNeedsModels: 'Load the models first.',
      pipelineRunning: 'Checking…',
      pipelineDone: '{headline} ({ms} ms)',

      errorPrefix: 'Something went wrong: {message}',
    },
    evaluate: {
      intro:
        'Runs every image in a folder through the real checker, one at a time, and measures how often it is right. Images are never stored; only scores are kept (in this browser).',
      folderLabel: 'Choose a folder with "ai" and "real" sub-folders',
      found: 'Found {ai} AI images and {real} real photos. manifest.csv: {manifest}.',
      problemsHeading: 'Problems found in the folder',
      moreProblems: '…and {count} more.',
      conditionLabel: 'Condition of these images',
      seedLabel: 'Random seed for the 50/50 split',
      targetFpLabel: 'Max real photos wrongly flagged when choosing thresholds (%)',
      targetMissLabel: 'Max AI images called "No signs" when choosing thresholds (%)',
      start: 'Start evaluation',
      cancel: 'Cancel',
      loadingModels: 'Getting the checker ready…',
      modelsFailed: 'The checker could not load its models; see Diagnostics.',
      progress: 'Checking image {done} of {total}…',
      cancelled: 'Cancelled after {done} images. Results below use the finished images.',
      finished: 'Finished {total} images in {minutes} minutes.',
      resultsHeading: 'Results (all images, shipped thresholds)',
      colMethod: 'Method',
      colFalsePositive: 'Real photos wrongly flagged',
      colDetection: 'AI caught',
      colCantTell: "Can't tell",
      colAccuracy: 'Accuracy',
      colAuc: 'AUC',
      product: 'Product (full decision logic)',
      ensemble: 'Ensemble mean',
      majority: 'Majority vote (score ≥ 0.5)',
      bySourceHeading: 'AI caught, by source',
      byTopicHeading: 'Real photos wrongly flagged, by topic',
      honestHeading: 'Honest thresholds (chosen on half A, tested on half B)',
      honestText:
        'Split by original image with seed {seed}: {a} images used to choose thresholds, {b} images to test them. Chosen: Signs at {ai} or more, No signs at {real} or less.',
      chosenRow: 'Chosen thresholds (half B)',
      shippedRow: 'Shipped thresholds (half B)',
      averageTime: 'Average time per image: {seconds} s. Images that could not be checked: {errors}.',
      downloadsHeading: 'Downloads',
      downloadCsv: 'Download per-image CSV',
      downloadSummary: 'Download summary.md',
      downloadThresholds: 'Download thresholds.json',
      thresholdsHelp: 'To use new thresholds: replace config/thresholds.json with the downloaded file and rebuild.',
      runsHeading: 'Saved runs (scores only)',
      noRuns: 'No saved runs yet.',
      runLine: '{condition}: {count} images, {date}',
      deleteRuns: 'Delete all saved runs',
      runsDeleted: 'All saved runs were deleted.',
      robustnessHeading: 'Robustness across conditions (latest run each)',
      colCondition: 'Condition',
      storageUnavailable: 'Saved runs are unavailable in this browser (storage blocked); results are still shown.',
    },
    variants: {
      intro:
        'Makes degraded copies of an evaluation folder (JPEG quality 70 and 40, half size, central 80 % crop) and downloads them as one zip with the same folder structure. Nothing leaves this device.',
      manual:
        'WhatsApp and screenshot copies must be made by hand: send each image to yourself on WhatsApp as a normal photo (not as a document) and save it back; or open each image full-screen on a phone and take a screenshot.',
      metadataNote: 'Re-saving removes all hidden information (metadata), as messaging apps do.',
      folderLabel: 'Choose a folder with "ai" and "real" sub-folders',
      start: 'Make variants',
      progress: 'Made {done} of {total} copies…',
      done: 'Done: {count} copies. Skipped (could not be read): {skipped}.',
      cancelled: 'Cancelled.',
      download: 'Download variants zip',
    },
  },
} as const;
