# Miale visual identity

Miale is a working name for the health cover marketplace. The [mark](public/sun.svg) combines a rising sun and two overlapping hills. The sign-in photograph shows an acacia at dawn in the Maasai Mara, Kenya. [Catherine Merlin on Unsplash](https://unsplash.com/photos/acacia-tree-silhouetted-against-an-african-sunset-Q4QXdCCbVzI) provided the photograph under the [Unsplash License](https://unsplash.com/license). Keep the mark beside the wordmark on entry screens and use it alone at favicon size.

## Insurer themes

Each insurer code maps to a theme in [insurer-theme.ts](src/insurer-theme.ts), and [dashboard.css](src/dashboard.css) holds its photo and accents. Every plan from an insurer shares its theme. The policy card on the overview and policy pages shows the photo. Plan pages show only a small square picture beside the insurer name. Navigation, type and main actions stay Miale's own.

| Theme | Insurer code | Photo | Accents |
| --- | --- | --- | --- |
| Acacia | ACACIA | Acacia at dawn, Maasai Mara | Honey #EFAA4B |
| Baobab | BAOBAB (Family and Lite) | Baobab at sunset, Tarangire | Terracotta #B5532F and #EB9A72 on umber #3B160C |
| Neutral | Any other code | None, a plain grey-green panel | #DFE6DC and #596961 |

## Photo credits

The photos are in [src/assets](src/assets). Each large photo has a smaller copy for phones.

| Files | Photo | License |
| --- | --- | --- |
| maasai-mara.avif, maasai-mara-small.avif, acacia-mark.webp | [Catherine Merlin on Unsplash](https://unsplash.com/photos/acacia-tree-silhouetted-against-an-african-sunset-Q4QXdCCbVzI) | [Unsplash License](https://unsplash.com/license) |
| baobab-tarangire.avif, baobab-tarangire-small.avif, baobab-mark.webp | [Baobab at sunset - Tanzania](https://commons.wikimedia.org/wiki/File:Baobab_at_sunset_-_Tanzania.jpg) by Gopal Vijayaraghavan, 2009, [originally on Flickr](https://www.flickr.com/photos/t3rmin4t0r/3926015865/) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |

The baobab files are cropped, resized and converted to AVIF or WebP. The page adds a colour overlay. The subject is *Adansonia digitata*, as categorised on Wikimedia Commons. The license requires attribution, so keep the credit line on every page that shows this photo, including the small picture on plan pages.

The four photos are AVIF, about half the size of the WebP files they replaced. They use 4:2:0 colour at quality 42, or 35 for the small baobab, at the slowest encoder effort. All current browsers show AVIF. An older one shows the panel's plain colour, which keeps the text readable, so give every photo a colour behind it. When replacing a photo, start from the original and not from these files, and compare the result at full size: skies show compression first.

## Colour and type

| Colour | Value | Role |
| --- | --- | --- |
| Pine | #123F35 | Top bar, headings, section rules and primary actions |
| Leaf | #19634F | Text links, interaction states and the focus ring on white |
| White | #FFFFFF | Page background |
| Honey | #EFAA4B | Warm accents, and the focus ring on the pine header |
| Sunrise | #E59132 | Rays of the mark |
| Ink | #192E29 | Input text and labels |
| Clay | #963E22 | Error text on pale peach |

Use Atkinson Hyperlegible Next for everything. It is served locally under the SIL Open Font License. Its zero has a slash, which keeps 0 and O apart in policy numbers. Until it arrives, text shows in Arial, which is nearly as wide. The wordmark is drawn in [brand.tsx](src/brand.tsx) and needs no font. Keep text left aligned. Use plain language, visible labels and one prominent action per screen. Pair errors with an icon and instructions.

The first font file a page fetches, [atkinson-hyperlegible-next-english.woff2](src/assets/atkinson-hyperlegible-next-english.woff2), is a cut-down copy under the [same license](src/assets/atkinson-hyperlegible-next-LICENSE.txt). It holds the printable ASCII characters, the no-break space and `©·×–—‘’“”•…−`, in weights 400 to 700. The browser fetches the full files for any other letter, such as those in an accented name. [fonts.css](src/fonts.css) lists which file has what. If the interface starts using another symbol often, add it with a tool such as `subset-font`, from the Latin file in the `@fontsource-variable` package, and update the list. Do not use weights outside 400 to 700.

## Layout

- Separate sections with a heading over a 2px pine rule, not with boxes or shadows. Corners are 4px.
- Put a value beside its label. Right-align only amounts that add up.
- Show a status as a small square and words in the status colour, not as a tinted pill.
- Do not put arrows on buttons or links. Arrows are for going back and for turning pages.
- Group a long page into tabs, as the policy page does. Keep the main action and the policy summary above the tabs.
- Do not leave one side of a wide page empty. Put related facts beside the main content, such as waiting periods beside limits, and let them stay in view beside a long form. Do not add filler.
- In a list of benefits, say once what every line shares, and show on each line only what differs.
- Write headings that say what the page is. Leave out slogans.

Desktop screens give the form and landscape equal emphasis. On phones, the photo becomes a shallow crop below the form so that the fields stay easy to reach. Respect reduced-motion preferences. Use the shared variables in [style.css](src/style.css) when adding new screens.
