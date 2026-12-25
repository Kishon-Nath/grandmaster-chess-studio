import './styles/tokens.css';
import './styles/layout.css';
import './styles/board.css';
import { GameController } from './controller/gameController';

const root = document.getElementById('app');
if (!root) {
  throw new Error('Root #app element not found');
}

const controller = new GameController(root);

window.addEventListener('beforeunload', () => {
  controller.dispose();
});
