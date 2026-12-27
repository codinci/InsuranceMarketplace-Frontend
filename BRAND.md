# Miale visual identity

Miale is a working name for the health cover marketplace. The [mark](public/sun.svg) combines a rising sun and two overlapping hills. The sign-in photograph shows an acacia at dawn in the Maasai Mara, Kenya. [Catherine Merlin on Unsplash](https://unsplash.com/photos/acacia-tree-silhouetted-against-an-african-sunset-Q4QXdCCbVzI) provided the photograph under the [Unsplash License](https://unsplash.com/license). Keep the mark beside the wordmark on entry screens and use it alone at favicon size.

## Insurer themes

Each insurer code maps to a theme in [insurer-theme.ts](src/insurer-theme.ts), and [dashboard.css](src/dashboard.css) holds its photo and accents. Every plan from an insurer shares its theme. The policy card on the overview and policy pages shows the photo. Plan pages show only a small round picture beside the insurer name. Navigation, type and main actions stay Miale's own.

| Theme | Insurer code | Photo | Accents |
| --- | --- | --- | --- |
| Acacia | ACACIA | Acacia at dawn, Maasai Mara | Honey #EFAA4B |
| Baobab | BAOBAB (Family and Lite) | Baobab at sunset, Tarangire | Terracotta #B5532F and #EB9A72 on umber #3B160C |
| Neutral | Any other code | None, a plain grey-green panel | #DFE6DC and #596961 |

## Photo credits

| Files | Photo | License |
| --- | --- | --- |
| maasai-mara.webp, acacia-mark.webp | [Catherine Merlin on Unsplash](https://unsplash.com/photos/acacia-tree-silhouetted-against-an-african-sunset-Q4QXdCCbVzI) | [Unsplash License](https://unsplash.com/license) |
| baobab-tarangire.webp, baobab-mark.webp | [Baobab at sunset - Tanzania](https://commons.wikimedia.org/wiki/File:Baobab_at_sunset_-_Tanzania.jpg) by Gopal Vijayaraghavan, 2009, [originally on Flickr](https://www.flickr.com/photos/t3rmin4t0r/3926015865/) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |

The baobab files are cropped, resized and converted to WebP. The page adds a colour overlay. The subject is *Adansonia digitata*, as categorised on Wikimedia Commons. The license requires attribution, so keep the credit line on every page that shows this photo, including the small picture on plan pages.

## Colour and type

| Colour | Value | Role |
| --- | --- | --- |
| Pine | #123F35 | Headings and primary actions |
| Leaf | #19634F | Text links and interaction states |
| Ivory | #FBFAF5 | Page background |
| Honey | #EFAA4B | Focus ring and warm accents |
| Sunrise | #E59132 | Rays of the mark |
| Ink | #192E29 | Input text and labels |
| Clay | #963E22 | Error text on pale peach |

Use Fraunces for the wordmark and headings, DM Sans for labels, actions and body copy. Both are served locally. Keep text left aligned in forms and centre the landscape caption. Use plain language, visible labels and one prominent action per screen. Pair errors with an icon and instructions.

Desktop screens give the form and landscape equal emphasis. On phones, the photo becomes a shallow crop below the form so that the fields stay easy to reach. Respect reduced-motion preferences. Use the shared variables in [style.css](src/style.css) when adding new screens.
