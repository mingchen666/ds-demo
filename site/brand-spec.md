# DS Chat website visual specification

## Redesign record

- Mode: redesign overhaul, with page routes, anchor links, release data, and plain-static hosting preserved
- Audience: Android users who configure their own model API keys
- Visual language: approachable chat product UI, grounded in DS Chat's existing app screens
- Design read: visual variance 4, motion 2, information density 4, asset dependence 7, brand fidelity 8
- Page structure: conversation-focused hero, supported services, concise feature list, real data-management screen, three installation steps
- Remove: dark-navy marketing panel, repeated card styling, generic feature icon tiles, and non-product decorative treatments

## Product assets

- Android app icon source: `android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png`
- Website app icon: `site/public/images/ds-chat-icon.png`
- Android conversation screenshot: `site/public/images/chat-home.png`
- Data-management screenshot: `site/public/images/import-settings.png`
- Service-provider marks: `site/public/providers/` SVG files

The website uses the actual Android app icon and screenshots. Screenshots remain unaltered apart from responsive sizing and the surrounding image frame.

## Interface tokens

- Primary action: `#3964FE` (`rgb(57, 100, 254)`)
- Primary hover: `#5686FE` (`rgb(86, 134, 254)`)
- Blue-tinted active surface: `#EDF3FE` (`rgb(237, 243, 254)`)
- Main text: `#0F1115` (`rgb(15, 17, 21)`)
- Secondary text: `#61666B` (`rgb(97, 102, 107)`)
- Page surface: `#FFFFFF`
- Secondary surfaces: `#F5F5F5`, `#F9FAFB`, and `#F1F3F5`
- Separator: `rgba(0, 0, 0, 0.1)`
- Type: platform system font stack, with PingFang SC and Microsoft YaHei fallbacks
- Controls: 6–9px corners. Product screenshots stay square and close to the application UI, with a fine edge and no phone-mockup shell or ambient shadow.
- Layout rhythm: 8px base spacing with 16, 24, 40, 64, and 96px section intervals
- Motion: short hover and focus feedback only. Reduced-motion preferences disable transitions.

The palette and type follow the Android interface tokens in `src/app/theme.css`.

## Product references

The Android UI is the visual reference. Its white reading surfaces, neutral separators, dark text, restrained blue actions, provider marks, and compact controls guide the site. The landing page uses the same actual conversation and settings screens shown in the app.
