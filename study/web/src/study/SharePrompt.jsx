import { Icon } from '../icons.jsx';
import { href } from '../route.js';
import { promptText } from './share-prompt.js';

// A small glass card above the study dock: not a modal, nothing is blocked. It offers the Hub page, a three-day
// snooze, or a close for this session.
export default function SharePrompt({ credits, onLater, onClose }) {
  return (
    <aside className="glass st-share" aria-label="Share with the Hub">
      <p className="st-share-text">{promptText(credits)}</p>
      <div className="st-share-acts">
        <a className="btn primary" href={href('add-to-hub')}>Add to the Hub</a>
        <button type="button" className="btn plain" onClick={onLater}>Ask me later</button>
      </div>
      <button type="button" className="navbtn st-share-x" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
    </aside>
  );
}
