import type { ComponentType, MouseEventHandler } from 'react';
import React from 'react';
import {
  Navigate as ReactRouterNavigate,
  Outlet as ReactRouterOutlet,
  useBlocker,
  useHref,
  useLinkClickHandler,
  useLocation,
  useNavigate as useReactRouterNavigate,
  useParams as useReactRouterParams,
} from 'react-router-dom';
import type { CreateLinkFn, PresentationParams, RoutingPort } from '../../application/shared/ports/routing.port';

const createLink: CreateLinkFn = <TProps extends object>(
  WrappedComponent: ComponentType<TProps>,
): ComponentType<{ to: string } & Omit<TProps, 'href'>> => {
  function CreatedLink({ to, ...rest }: { to: string } & Omit<TProps, 'href'>) {
    const href = useHref(to);
    const handleNavClick = useLinkClickHandler(to);
    const userOnClick = (rest as { onClick?: MouseEventHandler<HTMLAnchorElement> }).onClick;

    const onClick: MouseEventHandler<HTMLAnchorElement> = (e) => {
      userOnClick?.(e);
      handleNavClick(e);
    };

    return React.createElement(WrappedComponent, { ...rest, href, onClick } as unknown as TProps);
  }

  return CreatedLink;
};

export class ReactRouterRoutingAdapter {
  createPort(): RoutingPort {
    const useParams = <TKey extends string = string>(): PresentationParams<TKey> =>
      useReactRouterParams<TKey>() as PresentationParams<TKey>;
    const usePathname = (): string => useLocation().pathname;

    return {
      reload: () => window.location.reload(),
      createLink,
      Navigate: ReactRouterNavigate,
      Outlet: ReactRouterOutlet,
      useNavigate: useReactRouterNavigate,
      usePathname,
      useParams,
      useNavigationBlocker: (enabled) => {
        const blocker = useBlocker(enabled);
        return {
          blocked: blocker.state === 'blocked',
          proceed: () => blocker.proceed?.(),
          reset: () => blocker.reset?.(),
        };
      },
    };
  }
}
