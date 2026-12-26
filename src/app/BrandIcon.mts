import {createElement as h} from 'react';

// The shell labels the mark with adjacent text. The standalone icon needs no ARIA attributes.
export function BrandIcon({standalone = false}: {standalone?: boolean}) {
  const accessibility = standalone ? {} : {'aria-hidden': true, focusable: false};
  return h('svg', {xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 64 64',
    width: 40, height: 40, ...accessibility},
    h('rect', {width: 64, height: 64, fill: '#153e75'}),
    h('circle', {cx: 28, cy: 28, r: 12, fill: 'none', stroke: '#fff', strokeWidth: 4}),
    h('line', {x1: 37, y1: 37, x2: 49, y2: 49, stroke: '#fff', strokeWidth: 4.5, strokeLinecap: 'round'}),
    h('path', {d: 'M22 28.5l4.2 4.2 7.3-8.4', fill: 'none', stroke: '#f0a04b',
      strokeWidth: 3.5, strokeLinecap: 'round', strokeLinejoin: 'round'}));
}
