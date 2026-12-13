import { css } from '../../core/styles.js';

export const vectorFieldStyles = css`
  .helios-vector-field {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    align-items: center;
    gap: 5px;
    min-inline-size: 0;
    min-block-size: var(--helios-ui-target-min);
  }
  .helios-vector-field__component {
    display: flex;
    align-items: center;
    gap: 4px;
    min-inline-size: 0;
  }
  .helios-vector-field__caption {
    flex: none;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
  }
  .helios-vector-field__field {
    --helios-ui-number-width: 100%;
    flex: 1 1 0;
  }
`;
