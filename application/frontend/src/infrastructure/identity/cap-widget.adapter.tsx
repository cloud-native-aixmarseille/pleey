import { injectable } from 'inversify';
import { lazy, Suspense } from 'react';
import type { CaptchaWidgetPort, CaptchaWidgetProps } from '../../application/identity/ports/captcha-widget.port';

const NativeCapWidget = lazy(() => import('./cap-widget-view').then((module) => ({ default: module.CapWidgetView })));
function LazyCapWidget(props: CaptchaWidgetProps) {
  return (
    <Suspense fallback={<div role="status">{props.labels.verifying}</div>}>
      <NativeCapWidget {...props} />
    </Suspense>
  );
}

@injectable()
export class CapWidgetAdapter implements CaptchaWidgetPort {
  readonly Widget = LazyCapWidget;
}
