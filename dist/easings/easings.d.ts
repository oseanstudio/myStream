type EasingCollection = {
    out: any;
    in: any;
    inOut: any;
};
type EasingFunction = (duration: number, delay?: number) => EasingCollection;
declare const Easings: {
    [key: string]: EasingFunction;
};
export default Easings;
