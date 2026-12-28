/** Used by the build only: the sign-in page as HTML, so it is drawn before any code arrives. See vite.config.ts. */
import { renderToString } from 'react-dom/server'
import { App } from './main'

export const signInPage = () => renderToString(<App />)
