import * as fs from 'fs';
import * as path from 'path';

export function vector<T = any>(name: string): T {
  return JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../spec/vectors', name), 'utf8')) as T;
}
