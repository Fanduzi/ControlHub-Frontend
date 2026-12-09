export type OperatorSessionFeatures = {
  deploymentInvestigation?: boolean;
};

export type OperatorSessionIdentity = {
  email?: string;
  displayName?: string;
  role: string;
  features?: OperatorSessionFeatures;
};
